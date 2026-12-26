// Sign-in with passkeys. There are no emails or passwords, so there are none to leak.
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { isSigned, sign } from "./keys.ts";
import { reportsFor, type ReportSummary } from "./reports.ts";
import { confirmed, findAccount, fingerprint, later, readName, Refusal, secret, signedIn, type Account, type Role, type Visit } from "./visit.ts";

export const NEW_ACCOUNTS_A_DAY = 500;
const SESSION_DAYS = 30, MAX_PASSKEYS = 10;

type Purpose = "new" | "signin" | "add" | "recover" | "confirm";
/** Signed and sent to the browser, which sends it back. Nothing is stored until it has been used. */
type Challenge = { purpose: Purpose; account: string | null; name: string | null; recovery: string | null; expires_at: string; nonce: string };
type Passkey = { id: string; account: string; public_key: string; counter: number; transports: string };
export type Me = {
  account: { id: string; name: string } | null;
  passkeys: { id: string; created_at: string }[]; teams: { id: string; name: string; role: Role }[]; reports: ReportSummary[];
};

export async function me(visit: Visit): Promise<Me> {
  const account = await findAccount(visit);
  if (!account) return { account: null, passkeys: [], teams: [], reports: [] };
  const [passkeys, teams] = await visit.db.batch<never>([
    visit.db.prepare("SELECT id, created_at FROM passkeys WHERE account = ? ORDER BY created_at").bind(account.id),
    visit.db.prepare("SELECT teams.id, teams.name, members.role FROM members JOIN teams ON teams.id = members.team WHERE members.account = ? ORDER BY teams.name").bind(account.id),
  ]);
  return { account: { id: account.id, name: account.name }, passkeys: passkeys.results, teams: teams.results, reports: await reportsFor(visit.db, account.id) };
}

const cleanCode = (value: unknown) => (typeof value === "string" ? value.toLowerCase().replace(/[^a-z2-7]/g, "") : "");

/** Step one of using a passkey: hands the browser something to sign. */
export async function begin(visit: Visit) {
  const { db, now, body, host } = visit;
  const purpose = body.purpose as Purpose;
  let account: string | null = null, name: string | null = null, recovery: string | null = null;
  if (purpose === "new") {
    name = readName(body.name, "Your name");
    account = secret(16);
  } else if (purpose === "add" || purpose === "confirm") {
    const who: Account = await (purpose === "add" ? confirmed(visit) : signedIn(visit));
    account = who.id; name = who.name;
  } else if (purpose === "recover") {
    recovery = await fingerprint(cleanCode(body.code));
    const who = await db.prepare("SELECT id, name FROM accounts WHERE recovery = ?").bind(recovery).first<{ id: string; name: string }>();
    if (!who) throw new Refusal(404, "wrong_code", "That recovery code isn’t right. Check it and try again.");
    account = who.id; name = who.name;
  } else if (purpose !== "signin") throw new Refusal(400, "bad_request", "That request can’t be read.");

  const known = account && purpose !== "new" ? (await db.prepare("SELECT id, transports FROM passkeys WHERE account = ?").bind(account).all<Passkey>()).results : [];
  const keys = known.map((k) => ({ id: k.id, transports: JSON.parse(k.transports) as string[] }));
  if (keys.length >= MAX_PASSKEYS && purpose === "add") throw new Refusal(409, "too_many", `An account can have ${MAX_PASSKEYS} passkeys. Remove one first.`);
  const waiting = JSON.stringify({ purpose, account, name, recovery, expires_at: later(now, 5), nonce: secret() } satisfies Challenge);
  const challenge = `${await sign(db, "sign-in", waiting)}${waiting}`;
  const creating = purpose !== "signin" && purpose !== "confirm";
  const options = creating
    ? await generateRegistrationOptions({
      rpName: "RefugeeRoutes", rpID: host, userID: new TextEncoder().encode(account!), userName: name!, userDisplayName: name!, attestationType: "none", challenge,
      excludeCredentials: keys, authenticatorSelection: { residentKey: "required", userVerification: "required" }, supportedAlgorithmIDs: [-7, -257],
    })
    : await generateAuthenticationOptions({ challenge, rpID: host, userVerification: "required", allowCredentials: purpose === "confirm" ? keys : [] });

  return { creating, options };
}

const NOT_ACCEPTED = () => new Refusal(401, "not_accepted", "That passkey wasn’t accepted. Try again.");

const TOO_LATE = () => new Refusal(401, "too_late", "That took too long. Try again.");
async function readChallenge(db: Visit["db"], signed: string): Promise<Challenge | null> {
  let text = "";
  try { text = isoBase64URL.toUTF8String(signed); } catch { return null; }
  return await isSigned(db, "sign-in", text.slice(64), text.slice(0, 64)) ? JSON.parse(text.slice(64)) as Challenge : null;
}
/** Each challenge works once. Only called after the passkey has been checked, so nobody can fill this up without one. */
async function spend({ db }: Visit, challenge: string, { expires_at }: Challenge): Promise<void> {
  const first = await db.prepare("INSERT OR IGNORE INTO used_challenges (id, expires_at) VALUES (?, ?) RETURNING id").bind(await fingerprint(challenge), expires_at).first();
  if (!first) throw TOO_LATE();
}

/** Step two: checks what the browser signed. Each challenge works once. */
export async function finish(visit: Visit) {
  const { db, now, origin, host } = visit;
  const response = visit.body.response as RegistrationResponseJSON | AuthenticationResponseJSON;
  let signed = "";
  try { signed = JSON.parse(isoBase64URL.toUTF8String(response.response.clientDataJSON)).challenge; } catch { /* no challenge will match */ }
  if (typeof signed !== "string" || !signed) throw NOT_ACCEPTED();
  const started = await readChallenge(db, signed);
  if (!started || started.expires_at <= now.toISOString()) throw TOO_LATE();
  const { purpose } = started;
  // Adding or confirming only counts for the person who started it.
  const current = purpose === "add" || purpose === "confirm" ? await signedIn(visit) : null;
  if (current && current.id !== started.account) throw NOT_ACCEPTED();

  const checks = { expectedChallenge: signed, expectedOrigin: origin, expectedRPID: host, requireUserVerification: true };
  if (purpose === "signin" || purpose === "confirm") return useKey(visit, started, response as AuthenticationResponseJSON, checks);

  const result = await verifyRegistrationResponse({ ...checks, response: response as RegistrationResponseJSON }).catch(() => null);
  if (!result?.verified) throw NOT_ACCEPTED();
  await spend(visit, signed, started);
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  const account = started.account!, at = now.toISOString();
  const code = purpose === "add" ? null : secret();
  const recovery = code && await fingerprint(code);
  const { token, stored, expires } = await newToken(now);
  const steps = [];
  if (purpose === "new") {
    steps.push(db.prepare("INSERT INTO accounts (id, name, recovery, created_at) SELECT ?, ?, ?, ? WHERE (SELECT count(*) FROM accounts WHERE created_at >= ?) < ? RETURNING id")
      .bind(account, started.name, recovery, at, at.slice(0, 10), NEW_ACCOUNTS_A_DAY));
  } else if (purpose === "recover") {
    // The old code stops working here, so using it twice at once only succeeds once. Every other device is signed out.
    steps.push(db.prepare("UPDATE accounts SET recovery = ? WHERE id = ? AND recovery = ? RETURNING id").bind(recovery, account, started.recovery));
    steps.push(db.prepare("DELETE FROM sessions WHERE account IN (SELECT id FROM accounts WHERE id = ? AND recovery = ?)").bind(account, recovery));
  }
  const still = recovery ? "id = ? AND recovery = ?" : "id = ? AND ? IS NULL";
  steps.push(db.prepare(`INSERT INTO passkeys (id, account, public_key, counter, transports, created_at) SELECT ?, id, ?, ?, ?, ? FROM accounts WHERE ${still} RETURNING account AS id`)
    .bind(id, isoBase64URL.fromBuffer(publicKey), counter, JSON.stringify(transports ?? []), at, account, recovery));
  if (recovery) steps.push(db.prepare("INSERT INTO sessions (token, account, confirmed_at, expires_at) SELECT ?, id, ?, ? FROM accounts WHERE id = ? AND recovery = ?").bind(stored, at, expires, account, recovery));
  const done = await db.batch<{ id: string }>(steps);
  if (!done[0].results.length) throw purpose === "new" ? new Refusal(429, "daily_limit", "Too many accounts were made today. Try again tomorrow.") : NOT_ACCEPTED();
  if (recovery) visit.setSession(token, SESSION_DAYS * 86_400);
  return { recoveryCode: code && code.match(/.{1,5}/g)!.join("-") };
}

async function newToken(now: Date) {
  const token = secret(40);
  return { token, stored: await fingerprint(token), expires: later(now, SESSION_DAYS * 24 * 60) };
}

async function useKey(visit: Visit, started: Challenge, response: AuthenticationResponseJSON, checks: { expectedChallenge: string; expectedOrigin: string; expectedRPID: string; requireUserVerification: boolean }) {
  const { db, now } = visit;
  const key = typeof response.id === "string" ? await db.prepare("SELECT * FROM passkeys WHERE id = ?").bind(response.id).first<Passkey>() : null;
  if (!key) throw new Refusal(401, "unknown_passkey", "There is no account for that passkey. It may have been removed.");
  if (started.purpose === "confirm" && key.account !== started.account) throw NOT_ACCEPTED();
  const result = await verifyAuthenticationResponse({
    ...checks, response, credential: { id: key.id, publicKey: isoBase64URL.toBuffer(key.public_key), counter: key.counter, transports: JSON.parse(key.transports) },
  }).catch(() => null);
  if (!result?.verified) throw NOT_ACCEPTED();
  await spend(visit, checks.expectedChallenge, started);
  const counter = result.authenticationInfo.newCounter, at = now.toISOString();
  if (counter > key.counter) await db.prepare("UPDATE passkeys SET counter = ? WHERE id = ?").bind(counter, key.id).run();
  if (started.purpose === "confirm") {
    await db.prepare("UPDATE sessions SET confirmed_at = ? WHERE token = ?").bind(at, await fingerprint(visit.token!)).run();
    return {};
  }
  const { token, stored, expires } = await newToken(now);
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE account = ? AND expires_at <= ?").bind(key.account, at),
    db.prepare("INSERT INTO sessions (token, account, confirmed_at, expires_at) SELECT ?, account, ?, ? FROM passkeys WHERE id = ?").bind(stored, at, expires, key.id),
  ]);
  visit.setSession(token, SESSION_DAYS * 86_400);
  return {};
}

export async function rename(visit: Visit) {
  const { id } = await signedIn(visit);
  await visit.db.prepare("UPDATE accounts SET name = ? WHERE id = ?").bind(readName(visit.body.name, "Your name"), id).run();
}

export async function removePasskey(visit: Visit, key: string) {
  const { id } = await confirmed(visit);
  const gone = await visit.db.prepare("DELETE FROM passkeys WHERE id = ? AND account = ? AND (SELECT count(*) FROM passkeys WHERE account = ?) > 1 RETURNING id").bind(key, id, id).first();
  if (!gone) throw new Refusal(409, "last_passkey", "This is your only passkey. Add another before removing it.");
}

export async function newRecoveryCode(visit: Visit) {
  const { id } = await confirmed(visit), code = secret();
  await visit.db.prepare("UPDATE accounts SET recovery = ? WHERE id = ?").bind(await fingerprint(code), id).run();
  return { recoveryCode: code.match(/.{1,5}/g)!.join("-") };
}

export async function signOut(visit: Visit) {
  if (visit.token) await visit.db.prepare("DELETE FROM sessions WHERE token = ?").bind(await fingerprint(visit.token)).run();
  visit.setSession("", 0);
}
export async function signOutEverywhere(visit: Visit) {
  const { id } = await signedIn(visit);
  await visit.db.prepare("DELETE FROM sessions WHERE account = ?").bind(id).run();
  visit.setSession("", 0);
}

/** Deletes the account, its passkeys, its own reports, and any team nobody else is in. */
export async function remove(visit: Visit) {
  const { db } = visit, { id } = await confirmed(visit);
  const teams = JSON.stringify((await db.prepare("SELECT team FROM members WHERE account = ?").bind(id).all<{ team: string }>()).results.map((r) => r.team));
  const [gone] = await db.batch<{ id: string }>([
    db.prepare(`DELETE FROM accounts WHERE id = ? AND NOT EXISTS (
      SELECT 1 FROM members AS mine WHERE mine.account = ? AND mine.role = 'owner'
        AND EXISTS (SELECT 1 FROM members WHERE team = mine.team AND account <> mine.account)
        AND NOT EXISTS (SELECT 1 FROM members WHERE team = mine.team AND account <> mine.account AND role = 'owner')) RETURNING id`).bind(id, id),
    db.prepare("DELETE FROM teams WHERE id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM members WHERE team = teams.id)").bind(teams),
  ]);
  if (!gone.results.length) throw new Refusal(409, "last_owner", "You’re the only owner of a team with other people in it. Make someone else an owner, or delete the team, first.");
  visit.setSession("", 0);
}

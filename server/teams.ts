// Teams. Owners manage people, editors change reports, viewers read them.
import { fingerprint, later, readName, Refusal, secret, signedIn, type Role, type Visit } from "./visit.ts";

const MAX_TEAMS = 20, MAX_MEMBERS = 50, MAX_INVITES = 20, INVITE_DAYS = 7;
export type Team = { id: string; name: string; role: Role; you: string; members: { id: string; name: string; role: Role }[]; invites: { role: Role; expires_at: string }[] };

const IS_OWNER = "EXISTS (SELECT 1 FROM members AS me WHERE me.team = ? AND me.account = ? AND me.role = 'owner')";
const OTHER_OWNER = "EXISTS (SELECT 1 FROM members AS other WHERE other.team = members.team AND other.account <> members.account AND other.role = 'owner')";

/** People outside a team are told it doesn't exist. */
async function membership(visit: Visit, team: string, needs?: "owner") {
  const account = await signedIn(visit);
  const found = await visit.db.prepare("SELECT teams.name, members.role FROM members JOIN teams ON teams.id = members.team WHERE members.team = ? AND members.account = ?").bind(team, account.id).first<{ name: string; role: Role }>();
  if (!found) throw new Refusal(404, "not_found", "There is no team here that you’re in.");
  if (needs && found.role !== needs) throw new Refusal(403, "not_allowed", "Only a team’s owners can do this.");
  return { ...found, account: account.id };
}

export async function create(visit: Visit) {
  const { db } = visit, account = await signedIn(visit), id = secret(16);
  const [made] = await db.batch<{ id: string }>([
    db.prepare("INSERT INTO teams (id, name, created_at) SELECT ?, ?, ? WHERE (SELECT count(*) FROM members WHERE account = ?) < ? RETURNING id").bind(id, readName(visit.body.name, "The team’s name"), visit.now.toISOString(), account.id, MAX_TEAMS),
    db.prepare("INSERT INTO members (team, account, role) SELECT id, ?, 'owner' FROM teams WHERE id = ?").bind(account.id, id),
  ]);
  if (!made.results.length) throw new Refusal(409, "too_many", `You can be in ${MAX_TEAMS} teams.`);
  return { id };
}

export async function read(visit: Visit, team: string): Promise<Team> {
  const { name, role, account } = await membership(visit, team), { db } = visit;
  const [members, invites] = await db.batch<never>([
    db.prepare("SELECT accounts.id, accounts.name, members.role FROM members JOIN accounts ON accounts.id = members.account WHERE members.team = ? ORDER BY members.role = 'owner' DESC, members.role, accounts.name").bind(team),
    db.prepare("SELECT role, expires_at FROM invites WHERE team = ? AND expires_at > ? ORDER BY expires_at").bind(team, visit.now.toISOString()),
  ]);
  return { id: team, name, role, you: account, members: members.results, invites: role === "owner" ? invites.results : [] };
}

export async function rename(visit: Visit, team: string) {
  await membership(visit, team, "owner");
  await visit.db.prepare("UPDATE teams SET name = ? WHERE id = ?").bind(readName(visit.body.name, "The team’s name"), team).run();
}

export async function remove(visit: Visit, team: string) {
  const { account } = await membership(visit, team, "owner");
  await visit.db.prepare(`DELETE FROM teams WHERE id = ? AND ${IS_OWNER}`).bind(team, team, account).run();
}

const LAST_OWNER = () => new Refusal(409, "last_owner", "A team needs an owner. Make someone else an owner first.");

export async function changeRole(visit: Visit, team: string, member: string) {
  const { db, body } = visit, { account } = await membership(visit, team, "owner");
  const role = body.role as Role;
  if (!["owner", "editor", "viewer"].includes(role)) throw new Refusal(400, "bad_request", "That isn’t a role.");
  const there = await db.prepare("SELECT role FROM members WHERE team = ? AND account = ?").bind(team, member).first();
  if (!there) throw new Refusal(404, "not_found", "That person isn’t in this team.");
  const [changed] = await db.batch<{ role: Role }>([
    db.prepare(`UPDATE members SET role = ? WHERE team = ? AND account = ? AND ${IS_OWNER} AND (? = 'owner' OR role <> 'owner' OR ${OTHER_OWNER}) RETURNING role`).bind(role, team, member, team, account, role),
    // Someone who stops being an owner may still hold links they made, so those stop working.
    db.prepare("DELETE FROM invites WHERE team = ?1 AND ?2 <> 'owner' AND EXISTS (SELECT 1 FROM members WHERE team = ?1 AND account = ?3 AND role = ?2)").bind(team, role, member),
  ]);
  if (!changed.results.length) throw LAST_OWNER();
}

/** Owners can remove anyone. Everyone can remove themselves. */
export async function removeMember(visit: Visit, team: string, member: string) {
  const { db } = visit, { account } = await membership(visit, team);
  if (member !== account) await membership(visit, team, "owner");
  const there = await db.prepare("SELECT role FROM members WHERE team = ? AND account = ?").bind(team, member).first();
  if (!there) throw new Refusal(404, "not_found", "That person isn’t in this team.");
  const [gone] = await db.batch<{ account: string }>([
    db.prepare(`DELETE FROM members WHERE team = ? AND account = ? AND (account = ? OR ${IS_OWNER}) AND (role <> 'owner' OR ${OTHER_OWNER}) RETURNING account`).bind(team, member, account, team, account),
    // Only if they really left.
    db.prepare("DELETE FROM invites WHERE team = ?1 AND NOT EXISTS (SELECT 1 FROM members WHERE team = ?1 AND account = ?2)").bind(team, member),
  ]);
  if (!gone.results.length) throw LAST_OWNER();
}

export async function invite(visit: Visit, team: string) {
  const { db, now, body } = visit, { account } = await membership(visit, team, "owner");
  if (body.role !== "editor" && body.role !== "viewer") throw new Refusal(400, "bad_request", "People can be invited as an editor or a viewer.");
  const token = secret();
  const [, made] = await db.batch<{ team: string }>([
    db.prepare("DELETE FROM invites WHERE team = ? AND expires_at <= ?").bind(team, now.toISOString()),
    db.prepare(`INSERT INTO invites (token, team, role, expires_at) SELECT ?, ?, ?, ? WHERE ${IS_OWNER} AND (SELECT count(*) FROM invites WHERE team = ?) < ? RETURNING team`)
      .bind(await fingerprint(token), team, body.role, later(now, INVITE_DAYS * 24 * 60), team, account, team, MAX_INVITES),
  ]);
  if (!made.results.length) throw new Refusal(409, "too_many", `A team can have ${MAX_INVITES} unused invitations. Cancel them to make more.`);
  return { token };
}
export async function cancelInvites(visit: Visit, team: string) {
  await membership(visit, team, "owner");
  await visit.db.prepare("DELETE FROM invites WHERE team = ?").bind(team).run();
}

const NO_INVITE = () => new Refusal(404, "no_invite", "This invitation has been used, cancelled or is out of date. Ask for a new one.");
const inviteToken = ({ body }: Visit) => fingerprint(typeof body.token === "string" ? body.token : "");

export async function lookAtInvite(visit: Visit) {
  const found = await visit.db.prepare("SELECT teams.name, invites.role FROM invites JOIN teams ON teams.id = invites.team WHERE invites.token = ? AND invites.expires_at > ?").bind(await inviteToken(visit), visit.now.toISOString()).first<{ name: string; role: Role }>();
  if (!found) throw NO_INVITE();
  return found;
}

export async function acceptInvite(visit: Visit) {
  const { db } = visit, account = await signedIn(visit), token = await inviteToken(visit), at = visit.now.toISOString();
  const found = await db.prepare("SELECT team FROM invites WHERE token = ? AND expires_at > ?").bind(token, at).first<{ team: string }>();
  if (!found) throw NO_INVITE();
  const already = await db.prepare("SELECT role FROM members WHERE team = ? AND account = ?").bind(found.team, account.id).first();
  if (already) return { team: found.team };
  const [joined] = await db.batch<{ team: string }>([
    db.prepare(`INSERT INTO members (team, account, role) SELECT invites.team, ?, invites.role FROM invites WHERE token = ? AND expires_at > ?
      AND (SELECT count(*) FROM members WHERE team = invites.team) < ? AND (SELECT count(*) FROM members WHERE account = ?) < ? RETURNING team`).bind(account.id, token, at, MAX_MEMBERS, account.id, MAX_TEAMS),
    db.prepare("DELETE FROM invites WHERE token = ? AND EXISTS (SELECT 1 FROM members WHERE team = invites.team AND account = ?)").bind(token, account.id),
  ]);
  if (!joined.results.length) throw new Refusal(409, "full", `You couldn’t join. A team can have ${MAX_MEMBERS} people, and you can be in ${MAX_TEAMS} teams.`);
  return { team: found.team };
}

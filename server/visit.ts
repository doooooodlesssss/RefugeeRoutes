// What every signed-in request shares: who is asking, and how to say no.
import type { Database } from "./stored.ts";

export type Visit = {
  db: Database; now: Date; body: Record<string, unknown>; token: string | null;
  /** The site's own address, which passkeys are tied to. */
  origin: string; host: string;
  setSession(value: string, seconds: number): void;
};
export type Account = { id: string; name: string; confirmed_at: string };
export type Role = "owner" | "editor" | "viewer";

export class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz234567";
/** 32 letters can be picked evenly from a byte, so 26 of them can't be guessed. */
export const secret = (length = 26) => [...crypto.getRandomValues(new Uint8Array(length))].map((b) => LETTERS[b % 32]).join("");
/** Links, codes and session tokens are stored as this, so a leaked database can't be used to sign in. */
export async function fingerprint(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const later = (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

export async function findAccount({ db, token, now }: Visit): Promise<Account | null> {
  if (!token) return null;
  return db.prepare("SELECT accounts.id, accounts.name, sessions.confirmed_at FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE sessions.token = ? AND sessions.expires_at > ?")
    .bind(await fingerprint(token), now.toISOString()).first<Account>();
}
export async function signedIn(visit: Visit): Promise<Account> {
  const account = await findAccount(visit);
  if (!account) throw new Refusal(401, "signed_out", "Sign in to do this.");
  return account;
}
/** For changes that could lock someone out or can't be undone: a passkey must have been used in the last ten minutes. */
export async function confirmed(visit: Visit): Promise<Account> {
  const account = await signedIn(visit);
  if (account.confirmed_at < later(visit.now, -10)) throw new Refusal(403, "confirm", "Use your passkey again to confirm this.");
  return account;
}

/** Names of people and teams. Contact details aren't allowed in them. */
export function readName(value: unknown, what: string): string {
  const name = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (!name || [...name].length > 40) throw new Refusal(422, "bad_name", `${what} needs between 1 and 40 characters.`);
  if (!/^[\p{L}\p{M}\p{N} .,'’&()-]+$/u.test(name) || /(\p{N}[ .,()-]*){5}/u.test(name)) throw new Refusal(422, "bad_name", `${what} can use letters, spaces and a few numbers. Leave out email addresses, phone numbers and links.`);
  return name;
}

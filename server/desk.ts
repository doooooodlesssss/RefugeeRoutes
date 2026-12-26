// The signed-in part of the site: one table of addresses, and the checks every request goes through.
import * as accounts from "./accounts.ts";
import * as alerts from "./alerts.ts";
import { recordError } from "./errors.ts";
import { limit, type Limited } from "./limits.ts";
import * as reports from "./reports.ts";
import type { Database } from "./stored.ts";
import * as teams from "./teams.ts";
import { Refusal, type Visit } from "./visit.ts";

type Work = (visit: Visit, id: string, sub: string) => Promise<unknown>;
const ROUTES: [method: string, path: string, work: Work][] = [
  ["GET", "me", accounts.me],
  ["PATCH", "me", accounts.rename],
  ["DELETE", "me", accounts.remove],
  ["POST", "passkey/begin", accounts.begin],
  ["POST", "passkey/finish", accounts.finish],
  ["DELETE", "passkeys/:id", accounts.removePasskey],
  ["POST", "recovery", accounts.newRecoveryCode],
  ["POST", "signout", accounts.signOut],
  ["POST", "signout/everywhere", accounts.signOutEverywhere],
  ["POST", "teams", teams.create],
  ["GET", "teams/:id", teams.read],
  ["PATCH", "teams/:id", teams.rename],
  ["DELETE", "teams/:id", teams.remove],
  ["PATCH", "teams/:id/members/:sub", teams.changeRole],
  ["DELETE", "teams/:id/members/:sub", teams.removeMember],
  ["POST", "teams/:id/invites", teams.invite],
  ["DELETE", "teams/:id/invites", teams.cancelInvites],
  ["POST", "invites/look", teams.lookAtInvite],
  ["POST", "invites/accept", teams.acceptInvite],
  ["POST", "reports", reports.create],
  ["GET", "reports/:id", reports.read],
  ["PUT", "reports/:id", reports.update],
  ["DELETE", "reports/:id", reports.remove],
  ["POST", "reports/:id/share", reports.share],
  ["POST", "reports/:id/refresh", reports.refresh],
  ["GET", "alerts", alerts.list],
  ["POST", "alerts/:id/read", alerts.markRead],
  ["GET", "shared/:id", reports.readShared],
];
const MATCHERS = ROUTES.map(([method, path, work]) => ({ method, work, pattern: new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>[\\w-]{1,1400})")}$`) }));

/** Guessing at codes and links is held back more than ordinary changes. Reading isn't counted, because counting costs more than the read. */
const countedAs = (path: string, { purpose }: Record<string, unknown>): Limited[] =>
  path === "passkey/begin" ? (purpose === "new" ? ["signin", "signup"] : ["signin"]) : path.startsWith("invites/") ? ["signin"] : ["change"];

const MAX_BODY = 20_000;
export const COOKIE = "__Host-session";

export async function handle(request: Request, path: string, db: Database | undefined, now = new Date()): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  try {
    const url = new URL(request.url);
    // Browsers always say which site a change comes from. Anything else is turned away.
    if (request.method !== "GET" && request.headers.get("origin") !== url.origin) throw new Refusal(403, "wrong_origin", "This can only be done from the site itself.");
    const here = MATCHERS.flatMap(({ method, work, pattern }) => { const match = pattern.exec(path); return match ? [{ method, work, match }] : []; });
    if (!here.length) throw new Refusal(404, "not_found", "There is nothing at this address.");
    const route = here.find((r) => r.method === request.method);
    if (!route) throw new Refusal(405, "wrong_method", "That can’t be done here.");
    if (!db) throw new Error("No database is connected");

    let body: Record<string, unknown> = {};
    if (request.method !== "GET") {
      const text = await request.text();
      if (text.length > MAX_BODY) throw new Refusal(413, "too_long", "That is too long to save.");
      try { const read: unknown = text ? JSON.parse(text) : {}; if (read && typeof read === "object" && !Array.isArray(read)) body = read as typeof body; else throw new Error(); } catch { throw new Refusal(400, "bad_request", "That request can’t be read."); }
    }
    if (request.method !== "GET") for (const what of countedAs(path, body)) await limit(db, request, what, now);
    const token = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || null;
    const visit: Visit = {
      db, now, body, token, origin: url.origin, host: url.hostname,
      setSession: (value, seconds) => headers.set("set-cookie", `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`),
    };
    return send(200, await route.work(visit, route.match.groups?.id ?? "", route.match.groups?.sub ?? "") ?? {});
  } catch (error) {
    if (error instanceof Refusal) return send(error.status, { error: error.code, message: error.message });
    await recordError(db, "accounts and reports", error, now);
    return send(503, { error: "unavailable", message: "This isn’t available right now. Try again later." });
  }
}

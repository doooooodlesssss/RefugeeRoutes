// Keeps a short record of what went wrong. It never holds what someone typed, or who they were.
import type { Database } from "./stored.ts";
import { fingerprint, later } from "./visit.ts";

const MAX_KINDS = 200;

/** Anything in quotes, addresses and numbers could be about a person, so they're taken out. */
export const clean = (text: string) => text
  .replace(/(["'`“‘]).*?["'`”’]/g, "…").replace(/\S*[@/]\S*/g, "…").replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 200);

async function note(db: Database, place: string, what: string, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.prepare(`INSERT INTO errors (id, place, what, minutes, first_seen, last_seen)
    SELECT ?1, ?2, ?3, 1, ?4, ?4 WHERE (SELECT count(*) FROM errors) < ${MAX_KINDS} OR EXISTS (SELECT 1 FROM errors WHERE id = ?1)
    ON CONFLICT DO UPDATE SET minutes = minutes + 1, last_seen = excluded.last_seen WHERE last_seen <= ?5`)
    .bind((await fingerprint(`${place}\n${what}`)).slice(0, 16), place, what, at, later(now, -1)).run();
}

/** Logs an error on the server and records it. Recording must never cause a second failure. */
export async function recordError(db: Database | undefined, place: string, error: unknown, now = new Date()): Promise<void> {
  console.error(place, error);
  if (!db) return;
  try {
    const { name, message } = error instanceof Error ? error : new Error(String(error));
    await note(db, place, `${name}: ${clean(message)}`, now);
  } catch (second) { console.error("The error couldn't be recorded", second); }
}

const NAMES = new Set(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "InvalidStateError", "NotAllowedError", "SecurityError", "QuotaExceededError"]);
/** A report from a browser. Only the kind of error and its place in this site's code are kept, never the message. */
export async function recordBrowserError(db: Database, input: unknown, now = new Date()): Promise<boolean> {
  const { name, file, line, column, view } = (input ?? {}) as Record<string, unknown>;
  if (typeof file !== "string" || !/^[\w-]{1,60}\.js$/.test(file) || !Number.isInteger(line) || !Number.isInteger(column) || typeof view !== "string" || !/^[a-z]{1,12}$/.test(view)) return false;
  await note(db, `browser, ${view} page`, `${NAMES.has(name as string) ? name : "Error"} at ${file}:${line}:${column}`, now);
  return true;
}

export type Health = { ok: boolean; version: number | null; jobLastFinished: string | null; lastError: string | null };
const JOB = "alerts", LATE_MINUTES = 10;
export async function jobFinished(db: Database, now: Date): Promise<void> {
  await db.prepare("INSERT INTO job_runs (job, finished_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET finished_at = excluded.finished_at").bind(JOB, now.toISOString()).run();
}
/** Public, so it says when something went wrong but not what. */
export async function health(db: Database, now = new Date()): Promise<Health> {
  const row = await db.prepare("SELECT (SELECT max(id) FROM versions) AS version, (SELECT finished_at FROM job_runs WHERE job = ?) AS jobLastFinished, (SELECT max(last_seen) FROM errors) AS lastError")
    .bind(JOB).first<Omit<Health, "ok">>();
  const { version = null, jobLastFinished = null, lastError = null } = row ?? {};
  return { ok: version !== null && jobLastFinished !== null && jobLastFinished > later(now, -LATE_MINUTES), version, jobLastFinished, lastError };
}

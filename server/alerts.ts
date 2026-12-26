// When a new version of the figures arrives, finds every report it affects and alerts each person once.
// Nothing is remembered between runs except what is in the database, so a run can stop anywhere and the next one carries on.
import { runQuery } from "../shared/answer.ts";
import type { Query } from "../shared/query.ts";
import { recordError } from "./errors.ts";
import { readVersion, runOn, type Database } from "./stored.ts";
import { signedIn, type Visit } from "./visit.ts";

// Small enough for one run on Cloudflare's free plan. The next run is a minute later.
const REPORTS_A_RUN = 5, CHECKS_A_RUN = 3;
export const MAX_ATTEMPTS = 5;

/** The version this report's people last heard about: a revision they were told of, or the one the answer was saved from. */
const BASE = "coalesce((SELECT max(told.version) FROM revisions AS told WHERE told.report = held.report AND told.answer = held.answer), answers.version)";
/** An answer still to be checked. ?1 is the report and ?2 the version. */
const OPEN = `FROM report_answers AS held JOIN answers ON answers.id = held.answer WHERE held.report = ?1 AND ${BASE} < ?2
  AND NOT EXISTS (SELECT 1 FROM checks WHERE checks.answer = held.answer AND checks.base = ${BASE} AND checks.version = ?2 AND (checks.changed IS NOT NULL OR checks.attempts >= ${MAX_ATTEMPTS}))`;
const CHANGED = `FROM report_answers AS held JOIN answers ON answers.id = held.answer
  JOIN checks ON checks.answer = held.answer AND checks.base = ${BASE} AND checks.version = ?2 AND checks.changed = 1 WHERE held.report = ?1`;
const READY = `EXISTS (SELECT 1 FROM reports WHERE id = ?1 AND checked < ?2) AND NOT EXISTS (SELECT 1 ${OPEN})`;

/** Everything a report prints about an answer. Notes hold figures too, so they are compared as well. */
export const printed = ({ sentence, notes }: { sentence: string; notes: string[] }) => JSON.stringify([sentence, ...notes]);
/** The sentence, and any note that isn't the same on both sides. */
export function whatChanged(before: string, after: string): { before: string; after: string } {
  const old = JSON.parse(before) as string[], now = JSON.parse(after) as string[];
  const only = (mine: string[], other: string[]) => mine.filter((text, i) => i === 0 || !other.includes(text)).join(" ");
  return { before: only(old, now), after: only(now, old) };
}

type Open = { answer: string; base: number; query: string };

export async function runAlerts(db: Database, now = new Date()): Promise<{ version: number; checked: number; finished: number }> {
  const version = (await db.prepare("SELECT max(id) AS id FROM versions").first<{ id: number | null }>())?.id ?? 0;
  const { results: reports } = await db.prepare("SELECT id FROM reports WHERE checked < ? ORDER BY checked, id LIMIT ?").bind(version, REPORTS_A_RUN).all<{ id: string }>();
  let checked = 0, finished = 0;
  for (const { id } of reports) {
    const left = CHECKS_A_RUN - checked;
    const { results: open } = await db.prepare(`SELECT held.answer, ${BASE} AS base, answers.query ${OPEN} ORDER BY held.position LIMIT ?3`).bind(id, version, left + 1).all<Open>();
    for (const item of open.slice(0, left)) { await check(db, item, version); checked++; }
    if (open.length > left) break;
    finished += await tell(db, id, version, now);
  }
  return { version, checked, finished };
}

/** Works out one answer on both versions with today's code, so a change to the code can't look like a change to the figure. */
async function check(db: Database, { answer, base, query }: Open, version: number): Promise<void> {
  await db.prepare("INSERT INTO checks (answer, base, version, attempts) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET attempts = attempts + 1").bind(answer, base, version).run();
  try {
    const read = JSON.parse(query) as Query;
    const texts = [];
    for (const id of [base, version]) {
      const found = await readVersion(db, id);
      if (!found) throw new Error(`Version ${id} is missing`);
      const { sentence, notes } = await runOn(db, found, (data) => runQuery(read, data));
      texts.push(printed({ sentence, notes }));
    }
    const [before, after] = texts;
    await db.prepare("UPDATE checks SET changed = ?, before = ?, after = ? WHERE answer = ? AND base = ? AND version = ?").bind(before === after ? 0 : 1, before, after, answer, base, version).run();
  } catch (error) {
    // One answer that can't be checked must not hold up everyone else. It is tried again, then the report says so.
    await recordError(db, "alerts, one answer", error);
  }
}

/** Alerts everyone who can open the report, and marks it done. All of it happens, or none of it. */
async function tell(db: Database, report: string, version: number, now: Date): Promise<number> {
  const [, , done] = await db.batch<{ id: string }>([
    db.prepare(`INSERT OR IGNORE INTO alerts (account, report, version, created_at)
      SELECT person.account, ?1, ?2, ?3 FROM (
        SELECT owner AS account FROM reports WHERE id = ?1 AND owner IS NOT NULL
        UNION SELECT members.account FROM reports JOIN members ON members.team = reports.team WHERE reports.id = ?1
      ) AS person WHERE ${READY} AND EXISTS (SELECT 1 ${CHANGED})`).bind(report, version, now.toISOString()),
    db.prepare(`INSERT OR IGNORE INTO revisions (report, answer, version, before, after) SELECT ?1, held.answer, ?2, checks.before, checks.after ${CHANGED} AND ${READY}`).bind(report, version),
    db.prepare(`UPDATE reports SET checked = ?2 WHERE id = ?1 AND ${READY} RETURNING id`).bind(report, version),
  ]);
  return done.results.length;
}

export type Alert = { report: string; title: string; version: number; created_at: string; changes: { question: string; before: string; after: string }[] };
/** Unread alerts, for reports this person can still open. */
export async function list(visit: Visit): Promise<{ alerts: Alert[] }> {
  const { id } = await signedIn(visit);
  const { results } = await visit.db.prepare(`SELECT alerts.report, alerts.version, alerts.created_at, reports.title, (
      SELECT json_group_array(json_object('question', answers.question, 'before', revisions.before, 'after', revisions.after))
      FROM revisions JOIN answers ON answers.id = revisions.answer WHERE revisions.report = alerts.report AND revisions.version = alerts.version) AS changes
    FROM alerts JOIN reports ON reports.id = alerts.report
    WHERE alerts.account = ?1 AND alerts.read_at IS NULL AND (reports.owner = ?1 OR EXISTS (SELECT 1 FROM members WHERE members.team = reports.team AND members.account = ?1))
    ORDER BY alerts.version DESC, reports.title LIMIT 100`).bind(id).all<Omit<Alert, "changes"> & { changes: string }>();
  return { alerts: results.map((r) => ({ ...r, changes: (JSON.parse(r.changes) as Alert["changes"]).map((c) => ({ question: c.question, ...whatChanged(c.before, c.after) })) })) };
}
export async function markRead(visit: Visit, report: string) {
  const { id } = await signedIn(visit);
  await visit.db.prepare("UPDATE alerts SET read_at = ? WHERE account = ? AND report = ? AND version <= ? AND read_at IS NULL").bind(visit.now.toISOString(), id, report, Number(visit.body.version) || 0).run();
}

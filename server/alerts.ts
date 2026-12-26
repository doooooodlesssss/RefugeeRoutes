// When a new version of the figures arrives, finds every report it affects and alerts each person once.
// Nothing is remembered between runs except what is in the database, so a run can stop anywhere and the next one carries on.
import { runQuery } from "../shared/answer.ts";
import type { Query } from "../shared/query.ts";
import { recordError } from "./errors.ts";
import { readVersion, runOn, type Database } from "./stored.ts";
import { signedIn, type Visit } from "./visit.ts";

// Small enough for one run on Cloudflare's free plan. The next run is a minute later.
// Working out a figure is the slow part, so only that is rationed. Reports that share a figure, or have nothing to check, are all finished together.
const REPORTS_A_RUN = 200, CHECKS_A_RUN = 3;
export const MAX_ATTEMPTS = 5;

// In every statement below, ?1 is the newest version.
const DUE = `(SELECT id, owner, team, checked FROM reports WHERE checked < ?1 ORDER BY checked, id LIMIT ${REPORTS_A_RUN}) AS due`;
/** The version this report's people last heard about: a revision they were told of, or the one the answer was saved from. */
const BASE = "coalesce((SELECT max(told.version) FROM revisions AS told WHERE told.report = held.report AND told.answer = held.answer), answers.version)";
/** An answer still to be checked. */
const OPEN = `${BASE} < ?1 AND NOT EXISTS (SELECT 1 FROM checks WHERE checks.answer = held.answer AND checks.base = ${BASE} AND checks.version = ?1 AND (checks.changed IS NOT NULL OR checks.attempts >= ${MAX_ATTEMPTS}))`;
const READY = `NOT EXISTS (SELECT 1 FROM report_answers AS held JOIN answers ON answers.id = held.answer WHERE held.report = due.id AND ${OPEN})`;
/** Changed answers people haven't been told about. Once told, the base is the newest version, so they drop out. */
const CHANGED = `report_answers AS held JOIN answers ON answers.id = held.answer
  JOIN checks ON checks.answer = held.answer AND checks.base = ${BASE} AND checks.version = ?1 AND checks.changed = 1`;
/** A report can have several rounds of changes on one version, if an outdated answer is added later. */
const ROUND = "(SELECT coalesce(max(earlier.round), 0) + 1 FROM revisions AS earlier WHERE earlier.report = due.id AND earlier.version = ?1)";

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
  const waiting = await db.prepare("SELECT 1 FROM reports WHERE checked < ? LIMIT 1").bind(version).first();
  if (!waiting) return { version, checked: 0, finished: 0 };
  const { results: open } = await db.prepare(`SELECT held.answer, ${BASE} AS base, answers.query FROM ${DUE} JOIN report_answers AS held ON held.report = due.id JOIN answers ON answers.id = held.answer
    WHERE ${OPEN} GROUP BY 1, 2 ORDER BY min(due.checked), min(due.id), min(held.position) LIMIT ${CHECKS_A_RUN}`).bind(version).all<Open>();
  for (const item of open) await check(db, item, version);
  return { version, checked: open.length, finished: await tell(db, version, now) };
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

/** For every report that is fully checked: alerts everyone who can open it, and marks it done. All of it happens, or none of it. */
async function tell(db: Database, version: number, now: Date): Promise<number> {
  // Someone new to a report starts just before this round, so they aren't told about older ones.
  const alert = (person: string, from: string) => db.prepare(`INSERT INTO alerts (account, report, version, created_at, told, seen)
    SELECT ${person}, due.id, ?1, ?2, ${ROUND}, ${ROUND} - 1 FROM ${from} WHERE ${person} IS NOT NULL AND ${READY} AND EXISTS (SELECT 1 FROM ${CHANGED} WHERE held.report = due.id)
    ON CONFLICT DO UPDATE SET told = excluded.told, created_at = excluded.created_at`).bind(version, now.toISOString());
  const [, , , done] = await db.batch<{ id: string }>([
    alert("due.owner", DUE),
    alert("members.account", `${DUE} JOIN members ON members.team = due.team`),
    db.prepare(`INSERT INTO revisions (report, answer, version, before, after, round) SELECT due.id, held.answer, ?1, checks.before, checks.after, ${ROUND} FROM ${DUE} JOIN ${CHANGED} WHERE held.report = due.id AND ${READY}`).bind(version),
    db.prepare(`UPDATE reports SET checked = ?1 WHERE id IN (SELECT due.id FROM ${DUE} WHERE ${READY}) RETURNING id`).bind(version),
  ]);
  return done.results.length;
}

export type Alert = { report: string; title: string; version: number; told: number; created_at: string; changes: { question: string; before: string; after: string }[] };
/** Unread alerts, for reports this person can still open. */
export async function list(visit: Visit): Promise<{ alerts: Alert[] }> {
  const { id } = await signedIn(visit);
  const { results } = await visit.db.prepare(`SELECT alerts.report, alerts.version, alerts.told, alerts.created_at, reports.title, (
      SELECT json_group_array(json_object('question', answers.question, 'before', revisions.before, 'after', revisions.after))
      FROM revisions JOIN answers ON answers.id = revisions.answer WHERE revisions.report = alerts.report AND revisions.version = alerts.version AND revisions.round > alerts.seen) AS changes
    FROM alerts JOIN reports ON reports.id = alerts.report
    WHERE alerts.account = ?1 AND alerts.seen < alerts.told AND (reports.owner = ?1 OR EXISTS (SELECT 1 FROM members WHERE members.team = reports.team AND members.account = ?1))
    ORDER BY alerts.version DESC, reports.title LIMIT 100`).bind(id).all<Omit<Alert, "changes"> & { changes: string }>();
  return { alerts: results.map((r) => ({ ...r, changes: (JSON.parse(r.changes) as Alert["changes"]).map((c) => ({ question: c.question, ...whatChanged(c.before, c.after) })) })) };
}
/** Only covers what was on screen. told says how much that was, so a change that came in since stays unread. */
export async function markRead(visit: Visit, report: string) {
  const { id } = await signedIn(visit), told = Number(visit.body.told) || 0;
  await visit.db.prepare("UPDATE alerts SET seen = min(told, ?) WHERE account = ? AND report = ? AND version = ? AND seen < ?").bind(told, id, report, Number(visit.body.version) || 0, told).run();
}

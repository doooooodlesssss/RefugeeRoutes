// Saves an answer once, with everything needed to check it later, and reads it back.
import { headline, sourceOf, type Answer, type Row } from "../shared/answer.ts";
import { MAX_QUESTION } from "../shared/prompt.ts";
import type { Query, RawQuery } from "../shared/query.ts";
import { answerFrom, findVersion, type Database, type Version } from "./stored.ts";

export type SavedAnswer = {
  id: string; question: string; sentence: string; figure: number; unit: string; rows: Row[]; notes: string[];
  query: Query; source: string; version: number; downloaded: string; savedAt: string;
};
export type Outcome = { status: number; body: SavedAnswer | { error: string; message: string } };

/** Keeps one busy day from using up the free database allowance for everyone. */
export const DAILY_LIMIT = 1000;
const ID = /^[a-z2-7]{16}$/;

const no = (status: number, error: string, message: string): Outcome => ({ status, body: { error, message } });

/** The same question, query and version always get the same id, so saving twice gives one link. */
async function idFor(parts: unknown): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts))));
  let bits = "";
  for (const byte of digest.slice(0, 10)) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g)!.map((five) => "abcdefghijklmnopqrstuvwxyz234567"[parseInt(five, 2)]).join("");
}

export type StoredAnswer = { id: string; question: string; query: string; sentence: string; figure: number; unit: string; details: string; source: string; version: number; downloaded: string; created_at: string };
export const ANSWER_COLUMNS = "answers.*, versions.downloaded";
export function toAnswer({ details, created_at: savedAt, query, ...rest }: StoredAnswer): SavedAnswer {
  return { ...rest, ...(JSON.parse(details) as { rows: Row[]; notes: string[] }), query: JSON.parse(query), savedAt };
}

export async function readAnswer(db: Database, id: string): Promise<Outcome> {
  const row = ID.test(id) ? await db.prepare(`SELECT ${ANSWER_COLUMNS} FROM answers JOIN versions ON versions.id = answers.version WHERE answers.id = ?`).bind(id).first<StoredAnswer>() : null;
  return row ? { status: 200, body: toAnswer(row) } : no(404, "not_found", "There is no saved answer at this link.");
}

export async function saveAnswer(db: Database, input: unknown, now = new Date()): Promise<Outcome> {
  const { question: typed, query: raw, version: versionId } = (input ?? {}) as { question?: unknown; query?: unknown; version?: unknown };
  const question = typeof typed === "string" ? typed.trim().replace(/\s+/g, " ") : "";
  if (!question || question.length > MAX_QUESTION || !raw || typeof raw !== "object" || !Number.isInteger(versionId)) return no(400, "bad_request", "That answer can’t be saved.");

  const found = await findVersion(db, versionId as number);
  if (!found) return no(409, "unknown_version", "This version of the figures can’t be saved from yet. Reload the page and try again.");
  const { version, names } = found;

  // A saved question is public. Only words this site knows are kept, so nobody's name or number can end up in one.
  const [stranger] = [...names.unknown(question, true), ...(question.match(/\d{5,}|[@/\\<>]/g) ?? [])];
  if (stranger) return no(422, "unknown_word", `Saved questions are public, so they can only use words this site knows. Try it without “${stranger}”.`);

  // The figure is worked out here. Nothing the browser says about it is used.
  const answered = await answerFrom(db, version, names, raw as RawQuery, question);
  if (!("answer" in answered)) return no(422, "no_answer", "This question has no answer to save.");
  return storeAnswer(db, version, question, answered.query, answered.answer, now);
}

/** Writes down an answer the server has worked out. */
export async function storeAnswer(db: Database, version: Version, question: string, query: Query, answer: Answer, now: Date): Promise<Outcome> {
  const row = headline(query, answer);
  if (!row) return no(422, "no_answer", "This question has no figure to save.");

  const id = await idFor([version.id, question, query]);
  const day = now.toISOString().slice(0, 10);
  await db.prepare(`INSERT OR IGNORE INTO answers (id, question, query, sentence, figure, unit, details, source, version, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM answers WHERE created_at >= ?) < ?`)
    .bind(id, question, JSON.stringify(query), answer.sentence, row.value, answer.unit, JSON.stringify({ rows: answer.rows, notes: answer.notes }),
      sourceOf(query, version.downloaded), version.id, now.toISOString(), day, DAILY_LIMIT).run();
  const saved = await readAnswer(db, id);
  return saved.status === 200 ? saved : no(429, "daily_limit", "Too many answers were saved today. Try again tomorrow.");
}

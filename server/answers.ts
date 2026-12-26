// Saves an answer once, with everything needed to check it later, and reads it back.
import { headline, runQuery, sourceOf, type Answer, type Row } from "../shared/answer.ts";
import { MAX_QUESTION } from "../shared/prompt.ts";
import { interpret, type Query, type RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";
import { isSigned, readingOf } from "./keys.ts";
import { findVersion, runOn, type Database, type Version } from "./stored.ts";

export type SavedAnswer = {
  id: string; question: string; sentence: string; figure: number; unit: string; rows: Row[]; notes: string[];
  query: Query; source: string; version: number; downloaded: string; savedAt: string;
  /** The AI and the fixed rules read the question differently, so a person should check the answer fits it. */
  doubt?: true;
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
  return { ...rest, ...(JSON.parse(details) as { rows: Row[]; notes: string[]; doubt?: true }), query: JSON.parse(query), savedAt };
}

export async function readAnswer(db: Database, id: string): Promise<Outcome> {
  const row = ID.test(id) ? await db.prepare(`SELECT ${ANSWER_COLUMNS} FROM answers JOIN versions ON versions.id = answers.version WHERE answers.id = ?`).bind(id).first<StoredAnswer>() : null;
  return row ? { status: 200, body: toAnswer(row) } : no(404, "not_found", "There is no saved answer at this link.");
}

export async function saveAnswer(db: Database, input: unknown, now = new Date()): Promise<Outcome> {
  const { question: typed, query: raw, version: versionId, signature } = (input ?? {}) as { question?: unknown; query?: unknown; version?: unknown; signature?: unknown };
  const question = typeof typed === "string" ? typed.trim().replace(/\s+/g, " ") : "";
  if (!question || question.length > MAX_QUESTION || !raw || typeof raw !== "object" || !Number.isInteger(versionId)) return no(400, "bad_request", "That answer can’t be saved.");

  const found = await findVersion(db, versionId as number);
  if (!found) return no(409, "unknown_version", "This version of the figures can’t be saved from yet. Reload the page and try again.");
  const { version, names } = found;

  // A saved question is public. Only words this site knows are kept, so nobody's name or number can end up in one.
  const [stranger] = [...names.unknown(question, true), ...(question.match(/\d{5,}|[@/\\<>]/g) ?? [])];
  if (stranger) return no(422, "unknown_word", `Saved questions are public, so they can only use words this site knows. Try it without “${stranger}”.`);

  // The figure is worked out here. Nothing the browser says about it is used.
  const rules = rulesQuery(question, names, version.meta.to);
  const { read, plain, answer } = await runOn(db, version, (data) => {
    const read = interpret(raw as RawQuery, question, data, names);
    return { read, plain: interpret(rules, question, data, names), answer: read.kind === "query" ? runQuery(read.query, data) : null };
  });
  if (read.kind !== "query" || !answer) return no(422, "no_answer", "This question has no answer to save.");

  // The query has to be this site's own reading of the question: the fixed rules', or one the AI gave and the server signed.
  const same = plain.kind === "query" && JSON.stringify(read.query) === JSON.stringify(plain.query);
  if (!same && !await isSigned(db, "answers", readingOf(question, raw), signature)) return no(422, "mismatch", "That answer doesn’t belong to this question. Ask the question again, then save it.");
  // How long a list is doesn't change what it says.
  const doubt = plain.kind === "query" && JSON.stringify({ ...read.query, limit: 0 }) !== JSON.stringify({ ...plain.query, limit: 0 });
  return storeAnswer(db, version, question, read.query, answer, now, doubt);
}

/** Writes down an answer the server has worked out. */
export async function storeAnswer(db: Database, version: Version, question: string, query: Query, answer: Answer, now: Date, doubt = false): Promise<Outcome> {
  const row = headline(query, answer);
  if (!row) return no(422, "no_answer", "This question has no figure to save.");

  const id = await idFor([version.id, question, query]);
  const day = now.toISOString().slice(0, 10);
  await db.prepare(`INSERT OR IGNORE INTO answers (id, question, query, sentence, figure, unit, details, source, version, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM answers WHERE created_at >= ?) < ?`)
    .bind(id, question, JSON.stringify(query), answer.sentence, row.value, answer.unit, JSON.stringify({ rows: answer.rows, notes: answer.notes, ...(doubt && { doubt }) }),
      sourceOf(query, version.downloaded), version.id, now.toISOString(), day, DAILY_LIMIT).run();
  const saved = await readAnswer(db, id);
  return saved.status === 200 ? saved : no(429, "daily_limit", "Too many answers were saved today. Try again tomorrow.");
}

// POST /api/answers saves an answer. It takes the question, the query and the version, never a figure.
import { saveAnswer } from "../../../server/answers.ts";
import { fromElsewhere, reject, withDatabase, type Context } from "../../../server/http.ts";
import { limit } from "../../../server/limits.ts";

const MAX_BODY = 4000;

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (fromElsewhere(request)) return reject(403, "wrong_origin", "Answers can only be saved from this site.");
  const text = await request.text();
  if (text.length > MAX_BODY) return reject(413, "too_long", "That answer can’t be saved.");
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* saveAnswer turns away an empty body */ }
  return withDatabase(env, async (db) => { await limit(db, request, "save"); return saveAnswer(db, body); });
}

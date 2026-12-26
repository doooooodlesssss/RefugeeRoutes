// POST /api/errors records that something broke in a visitor's browser.
import { recordBrowserError } from "../../server/errors.ts";
import { fromElsewhere, reject, withDatabase, type Context } from "../../server/http.ts";
import { limit } from "../../server/limits.ts";

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (fromElsewhere(request)) return reject(403, "wrong_origin", "Errors can only be reported from this site.");
  const text = await request.text();
  let body: unknown = null;
  try { if (text.length < 1000) body = JSON.parse(text); } catch { /* turned away below */ }
  return withDatabase(env, async (db) => {
    await limit(db, request, "error");
    return await recordBrowserError(db, body) ? { status: 200, body: {} } : { status: 400, body: { error: "bad_request", message: "That report can’t be read." } };
  });
}

// GET /api/answers/:id reads a saved answer. It never changes, so it can be cached for good.
import { readAnswer } from "../../../server/answers.ts";
import { withDatabase, type Context } from "../../../server/http.ts";

export const onRequestGet = ({ env, params }: Context): Promise<Response> =>
  withDatabase(env, (db) => readAnswer(db, String(params.id)), "public, max-age=31536000, immutable");

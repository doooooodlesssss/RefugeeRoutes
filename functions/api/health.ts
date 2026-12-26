// GET /api/health says whether the database and the scheduled job are working. A GitHub job reads it every hour.
import { health } from "../../server/errors.ts";
import { send, type Context } from "../../server/http.ts";

export async function onRequestGet({ env }: Context): Promise<Response> {
  try {
    const state = await health(env.DB!);
    return send(state.ok ? 200 : 503, state);
  } catch (error) {
    console.error("Health check failed", error);
    return send(503, { ok: false });
  }
}

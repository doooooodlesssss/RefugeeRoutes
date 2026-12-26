import { recordError } from "./errors.ts";
import type { Database } from "./stored.ts";
import { Refusal } from "./visit.ts";

export type Context = { request: Request; env: { DB?: Database }; params: Record<string, string | string[]> };

/** Browsers send this header with every write, so another site can't save answers through a visitor. */
export const fromElsewhere = (request: Request) => {
  const origin = request.headers.get("origin");
  return origin !== null && (!URL.canParse(origin) || new URL(origin).host !== new URL(request.url).host);
};

export const send = (status: number, body: unknown, cache = "no-store") => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": cache } });

/** Runs one request against the database. Failures are logged here, and the visitor gets a plain message. */
export async function withDatabase(env: Context["env"], work: (db: Database) => Promise<{ status: number; body: unknown }>, cache?: string): Promise<Response> {
  const unavailable = { error: "unavailable", message: "Saved answers aren’t available right now. Try again later." };
  if (!env.DB) return send(503, unavailable);
  try {
    const { status, body } = await work(env.DB);
    return send(status, body, status === 200 ? cache : undefined);
  } catch (error) {
    if (error instanceof Refusal) return reject(error.status, error.code, error.message);
    await recordError(env.DB, "saved answers", error);
    return send(503, unavailable);
  }
}
export const reject = (status: number, error: string, message: string) => send(status, { error, message });

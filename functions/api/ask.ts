// Cloudflare Pages Function. Turns a question into a query with Workers AI and returns the query.
// It has no access to the data, so it can't return a figure. The browser checks and runs the query.
import { buildPrompt, DEFAULT_MODEL, MAX_QUESTION, modelInput, modelText, readJson } from "../../shared/prompt.ts";
import { RAW_QUERY_SCHEMA } from "../../shared/query.ts";
import { recordError } from "../../server/errors.ts";
import { readingOf, sign } from "../../server/keys.ts";
import { limit } from "../../server/limits.ts";
import type { Database } from "../../server/stored.ts";
import { Refusal } from "../../server/visit.ts";
import manifest from "../../data/manifest.json";

type Env = { AI?: { run(model: string, input: unknown): Promise<unknown> }; ASK_MODEL?: string; DB?: Database };
type Context = { request: Request; env: Env; waitUntil(work: Promise<unknown>): void };

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": status === 200 ? "public, max-age=86400" : "no-store" } });

export async function onRequestPost({ request, env, waitUntil }: Context): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return reply({ error: "wrong_origin" }, 403);
  if (!env.AI) return reply({ error: "ai_unavailable" }, 503);

  const body = (await request.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim().replace(/\s+/g, " ") : "";
  if (!question || question.length > MAX_QUESTION) return reply({ error: "bad_question" }, 400);

  // The same question always gives the same query, so don't spend the daily allowance twice.
  const model = env.ASK_MODEL ?? DEFAULT_MODEL;
  const cache = (globalThis as unknown as { caches: { default: Cache } }).caches.default;
  const key = new Request(`${new URL(request.url).origin}/api/ask?signed&v=${manifest.to}&m=${encodeURIComponent(model)}&q=${encodeURIComponent(question.toLowerCase())}`);
  const saved = await cache.match(key);
  if (saved) return saved;

  try {
    if (env.DB) await limit(env.DB, request, "ask");
  } catch (error) {
    // The browser reads the question with fixed rules instead. If the counting itself breaks, the question still goes through.
    if (error instanceof Refusal) return reply({ error: error.code }, error.status);
    await recordError(env.DB, "counting questions", error);
  }

  try {
    const result = await env.AI.run(model, modelInput(buildPrompt(manifest.from, manifest.to), question, RAW_QUERY_SCHEMA));
    const query = readJson(modelText(result));
    if (!query) return reply({ error: "no_query" }, 502);
    // Lets the server recognise this reading if the answer is saved.
    const signature = env.DB ? await sign(env.DB, "answers", readingOf(question, query)).catch(() => null) : null;
    const response = reply({ query, model, signature });
    // An unsigned one can't be saved, so it isn't kept for the next person.
    if (env.DB && !signature) return response;
    waitUntil(cache.put(key, response.clone()));
    return response;
  } catch (error) {
    // Includes running out of the free daily allowance. The site falls back to rules.ts.
    await recordError(env.DB, "Workers AI", error);
    return reply({ error: "ai_unavailable" }, 503);
  }
}

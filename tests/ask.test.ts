import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "../functions/api/ask.ts";

const saved = new Map<string, Response>();
beforeEach(() => {
  saved.clear();
  vi.stubGlobal("caches", { default: { match: async (r: Request) => saved.get(r.url)?.clone(), put: async (r: Request, res: Response) => void saved.set(r.url, res) } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
const call = async (question: unknown, run?: () => Promise<{ response?: unknown }>, origin = "https://site.test") => {
  const work: Promise<unknown>[] = [];
  const res = await onRequestPost({
    request: new Request("https://site.test/api/ask", { method: "POST", headers: { origin }, body: JSON.stringify({ question }) }),
    env: { AI: run && { run } }, waitUntil: (p) => void work.push(p),
  });
  await Promise.all(work);
  return res;
};

describe("the AI endpoint", () => {
  it("returns the model's query and nothing else", async () => {
    const res = await call("How many refugees?", async () => ({ response: '{"intent":"total"}' }));
    expect(await res.json()).toMatchObject({ query: { intent: "total" } });
  });
  it("spends the allowance once for a repeated question", async () => {
    const run = vi.fn(async () => ({ response: { intent: "total" } }));
    await call("How many refugees?", run);
    await call("how many  REFUGEES?", run);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("reports a spent allowance, a missing AI or a bad reply as an error, so the site uses its rules", async () => {
    expect((await call("Hi", async () => { throw new Error("daily limit"); })).status).toBe(503);
    expect((await call("Hi")).status).toBe(503);
    expect((await call("Hi", async () => ({ response: "I think it's 5 million" }))).status).toBe(502);
  });
  it("turns away other sites, empty questions and very long ones", async () => {
    const run = vi.fn(async () => ({ response: {} }));
    expect((await call("Hi", run, "https://elsewhere.test")).status).toBe(403);
    expect((await call("", run)).status).toBe(400);
    expect((await call("x".repeat(201), run)).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
});

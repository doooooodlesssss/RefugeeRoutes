import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestPost as ask } from "../functions/api/ask.ts";
import { onRequestPost as save } from "../functions/api/answers/index.ts";
import { onRequestPost as reportError } from "../functions/api/errors.ts";
import { onRequestGet as readHealth } from "../functions/api/health.ts";
import job from "../jobs/alerts.ts";
import { handle } from "../server/desk.ts";
import { clean, health, jobFinished, recordError } from "../server/errors.ts";
import { limit, LIMITS, networkOf, tidyLimits } from "../server/limits.ts";
import type { Database } from "../server/stored.ts";
import { file, newDatabase } from "./database.ts";

const SITE = "https://site.test", now = new Date("2027-03-04T10:05:00Z");
const from = (ip: string, path = "", body?: unknown) => new Request(`${SITE}/${path}`, { method: "POST", headers: { origin: SITE, "cf-connecting-ip": ip }, body: JSON.stringify(body ?? {}) });
let sqlite: DatabaseSync, db: Database;
const everything = () => JSON.stringify(["limits", "day_keys", "errors"].map((t) => sqlite.prepare(`SELECT * FROM ${t}`).all()));
beforeEach(() => { ({ sqlite, db } = newDatabase()); vi.spyOn(console, "error").mockImplementation(() => undefined); });

describe("limits", () => {
  const use = async (ip: string, times: number, at = now) => { for (let i = 0; i < times; i++) await limit(db, from(ip), "save", at); };
  it("stops one visitor without touching anyone else", async () => {
    await use("203.0.113.7", LIMITS.save[0]);
    await expect(use("203.0.113.7", 1)).rejects.toMatchObject({ status: 429, message: expect.stringContaining("55 minutes") });
    await use("203.0.113.8", 1);
    await limit(db, from("203.0.113.7"), "ask", now);
    await use("203.0.113.7", 1, new Date("2027-03-04T11:00:00Z"));
  });
  it("lets exactly the right number through when they all arrive at once", async () => {
    const all = await Promise.allSettled(Array.from({ length: LIMITS.save[0] + 20 }, () => use("203.0.113.7", 1)));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(LIMITS.save[0]);
    expect(sqlite.prepare("SELECT used FROM limits").all()).toEqual([{ used: LIMITS.save[0] }]);
  });
  it("counts a home's IPv6 block as one visitor", () => {
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:0db8:0001:0002:bbbb:0:0:9"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("2001:db8:1:2::1")).not.toBe(networkOf("2001:db8:1:3::1"));
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
  });
  it("never stores an address, and can't be linked from one day to the next", async () => {
    await use("203.0.113.7", 1);
    const [today] = sqlite.prepare("SELECT visitor FROM limits").all();
    expect(everything()).not.toContain("203.0.113");
    await use("203.0.113.7", 1, new Date("2027-03-05T00:01:00Z"));
    await tidyLimits(db, new Date("2027-03-05T00:02:00Z"));
    expect(sqlite.prepare("SELECT day FROM day_keys").all()).toEqual([{ day: "2027-03-05" }]);
    const rest = sqlite.prepare("SELECT visitor FROM limits").all();
    expect(rest).toHaveLength(1);
    expect(rest[0].visitor).not.toBe(today.visitor);
  });

  const over = (what: string) => sqlite.exec(`UPDATE limits SET used = 100000 WHERE what = '${what}'`);
  it("covers saving, asking, reporting errors and every change to an account", async () => {
    const ip = "203.0.113.7", env = { DB: db };
    const desk = (path: string, body = {}) => handle(from(ip, `api/desk/${path}`, body), path, db);
    const AI = { run: async () => ({ response: "{\"intent\":\"total\"}" }) };
    vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => undefined } });
    const question = () => ask({ request: from(ip, "api/ask", { question: "How many Syrians are in Germany?" }), env: { ...env, AI }, waitUntil: () => undefined });
    const tries: [string, () => Promise<Response>][] = [
      ["save", () => save({ request: from(ip, "api/answers"), env, params: {} })], ["ask", question],
      ["error", () => reportError({ request: from(ip, "api/errors"), env, params: {} })],
      ["signin", () => desk("passkey/begin", { purpose: "recover", code: "x" })], ["signin", () => desk("invites/look", { code: "x" })],
      ["signup", () => desk("passkey/begin", { purpose: "new", name: "Ana" })], ["change", () => desk("reports", { title: "Syria" })],
    ];
    for (const [what, go] of tries) {
      expect((await go()).status, what).not.toBe(429);
      over(what);
      expect((await go()).status, what).toBe(429);
      sqlite.exec("DELETE FROM limits");
    }
    vi.unstubAllGlobals();
  });
  it("still answers questions if the counting breaks", async () => {
    vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => undefined } });
    sqlite.exec("DROP TABLE limits");
    const res = await ask({ request: from("203.0.113.7", "api/ask", { question: "How many Syrians are in Germany?" }), env: { DB: db, AI: { run: async () => ({ response: "{\"intent\":\"total\"}" }) } }, waitUntil: () => undefined });
    expect(res.status).toBe(200);
    vi.unstubAllGlobals();
  });
});

describe("errors", () => {
  const errors = () => sqlite.prepare("SELECT place, what, minutes FROM errors").all();
  it("are counted by kind, at most once a minute", async () => {
    for (const s of [0, 1, 30]) await recordError(db, "job", new TypeError("Version 3 is missing"), new Date(now.getTime() + s * 1000));
    await recordError(db, "job", new TypeError("Version 4 is missing"), new Date(now.getTime() + 61_000));
    expect(errors()).toEqual([{ place: "job", what: "TypeError: Version # is missing", minutes: 2 }]);
  });
  it("leave out anything someone could have typed", async () => {
    expect(clean("No name \"Amina Yusuf\" for amina@example.com at https://x.test/?q=Amina, call 0712345678")).toBe("No name … for … at … call #");
  });
  it("from a browser keep only the kind and the place in the code", async () => {
    const sent = (body: unknown) => reportError({ request: from("203.0.113.7", "api/errors", body), env: { DB: db }, params: {} });
    const good = { name: "TypeError", message: "Amina Yusuf", file: "index-abc_1.js", line: 1, column: 20, view: "map" };
    expect((await sent(good)).status).toBe(200);
    expect((await sent({ ...good, name: "Amina" })).status).toBe(200);
    for (const bad of [{ file: "Amina Yusuf" }, { file: "../x.js" }, { line: "Amina" }, { view: "Amina Yusuf" }]) expect((await sent({ ...good, ...bad })).status).toBe(400);
    expect(errors().map((e) => e.what).sort()).toEqual(["Error at index-abc_1.js:1:20", "TypeError at index-abc_1.js:1:20"]);
    expect(everything()).not.toContain("Amina");
  });
  it("stop at 200 kinds, and never cause a second failure", async () => {
    const letters = (n: number) => String.fromCharCode(97 + (n % 26), 97 + Math.floor(n / 26));
    for (let i = 0; i < 230; i++) await recordError(db, "job", new Error(letters(i)), now);
    expect(errors()).toHaveLength(200);
    sqlite.exec("DROP TABLE errors");
    await expect(recordError(db, "job", new Error("x"))).resolves.toBeUndefined();
  });
});

describe("the health check", () => {
  it("fails when the job is late or the database is gone, and doesn't say what went wrong", async () => {
    expect((await health(db, now)).ok).toBe(false);
    await jobFinished(db, now);
    expect(await health(db, new Date(now.getTime() + 9 * 60_000))).toMatchObject({ ok: true, version: 1, lastError: null });
    expect((await health(db, new Date(now.getTime() + 11 * 60_000))).ok).toBe(false);
    await recordError(db, "secret place", new Error("secret detail"), now);
    expect(JSON.stringify(await health(db, now))).not.toContain("secret");
    expect((await readHealth({ request: new Request(SITE), env: {}, params: {} })).status).toBe(503);
  });
  it("sees a job that keeps failing", async () => {
    await job.scheduled(null, { DB: db });
    expect((await health(db)).ok).toBe(true);
    sqlite.exec("DELETE FROM job_runs; ALTER TABLE reports RENAME TO gone");
    await expect(job.scheduled(null, { DB: db })).rejects.toThrow();
    expect(await health(db)).toMatchObject({ ok: false, lastError: expect.any(String) });
  });
});

it("says on the site what the limits are", () => {
  const page = readFileSync(file("src/views/DesignView.tsx"), "utf8");
  for (const what of ["ask", "save", "signup"]) expect(page).toContain(`LIMITS.${what}`);
});

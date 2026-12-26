// Five faults that were once in the site. Each test failed before its fix.
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestPost as askAi } from "../functions/api/ask.ts";
import type { Alert } from "../server/alerts.ts";
import { runAlerts } from "../server/alerts.ts";
import { saveAnswer, type SavedAnswer } from "../server/answers.ts";
import { handle } from "../server/desk.ts";
import type { Report } from "../server/reports.ts";
import type { Database } from "../server/stored.ts";
import { fingerprint } from "../server/visit.ts";
import { Dataset } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import type { RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";
import { Authenticator } from "./authenticator.ts";
import { newDatabase, raw, revise, versionOf } from "./database.ts";

const names = new CountryNames(new Dataset(raw)), SITE = "https://site.test", now = new Date("2027-03-04T10:00:00Z");
const SYRIA = "How many Syrians were living in Germany in 2016?", IRAN = "How many Afghans are in Iran?";
const v2 = versionOf(revise(raw, ["SYR", "DEU", 0, 2016, 1000], ["AFG", "IRN", 0, 2025, 7]), 2, raw);
let sqlite: DatabaseSync, db: Database, syria: string, iran: string;
const count = (table: string) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;
const save = (question: string, query: RawQuery = rulesQuery(question, names, raw.to), more = {}) => saveAnswer(db, { question, query, version: 1, ...more }, now);
async function person(id: string) {
  sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, '2027')").run(id, id, id);
  sqlite.prepare("INSERT INTO sessions VALUES (?, ?, '2027', '2099')").run(await fingerprint(id), id);
}
async function call<T = Record<string, never>>(who: string, method: string, path: string, body?: unknown, ip = "") {
  const headers: Record<string, string> = { origin: SITE, cookie: `__Host-session=${who}` };
  if (ip) headers["cf-connecting-ip"] = ip;
  const res = await handle(new Request(`${SITE}/api/desk/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), path, db, now);
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}
beforeEach(async () => {
  ({ sqlite, db } = newDatabase());
  for (const p of ["ana", "ben"]) await person(p);
  [syria, iran] = [((await save(SYRIA)).body as SavedAnswer).id, ((await save(IRAN)).body as SavedAnswer).id];
});

describe("1. alerts that went missing", () => {
  const unread = async () => (await call<{ alerts: (Alert & { told?: number })[] }>("ana", "GET", "alerts")).body.alerts;
  const read = (a: Alert) => call("ana", "POST", `alerts/${a.report}/read`, a);
  const settle = async () => { for (let i = 0; i < 9; i++) await runAlerts(db, now); };
  async function start() {
    const { id } = (await call<{ id: string }>("ana", "POST", "reports", { title: "Syria", answers: [syria] })).body;
    sqlite.exec(v2); await settle();
    return { id, add: async () => { const r = (await call<Report>("ana", "GET", `reports/${id}`)).body; await call("ana", "PUT", `reports/${id}`, { title: "Syria", answers: [syria, iran], stamp: r.stamp }); await settle(); } };
  }
  it("an outdated answer added after the alert was read gets its own alert, about that answer only", async () => {
    const { add } = await start();
    await read((await unread())[0]);
    expect(await unread()).toEqual([]);
    await add();
    expect((await unread()).map((a) => a.changes.map((c) => c.question))).toEqual([[IRAN]]);
    await read((await unread())[0]); await settle();
    expect(await unread()).toEqual([]);
  });
  it("and several changes found together stay in one round", async () => {
    await call("ana", "POST", "reports", { title: "Syria", answers: [syria, iran] });
    sqlite.exec(v2); await settle();
    expect(sqlite.prepare("SELECT round FROM revisions").all()).toEqual([{ round: 1 }, { round: 1 }]);
    expect((await unread())[0].changes).toHaveLength(2);
  });
  it("marking an alert as read doesn't hide a change that came in after the page loaded", async () => {
    const { add } = await start(), [onScreen] = await unread();
    await add();
    await read(onScreen);
    expect((await unread()).map((a) => a.changes.map((c) => c.question))).toEqual([[IRAN]]);
  });
});

describe("2. alerts held up by other reports", () => {
  const runsUntilTold = async () => { for (let run = 1; run < 200; run++) { await runAlerts(db, now); if (sqlite.prepare("SELECT 1 FROM alerts WHERE account = 'ana'").get()) return run; } return Infinity; };
  const fill = (n: number, answer?: string) => { for (let i = 0; i < n; i++) {
    sqlite.prepare("INSERT INTO reports (id, owner, title, stamp, updated_at) VALUES (?, 'ben', 'x', 'x', '2027')").run(`a${String(i).padStart(4, "0")}`);
    if (answer) sqlite.prepare("INSERT INTO report_answers (report, position, answer) VALUES (?, 0, ?)").run(`a${String(i).padStart(4, "0")}`, answer);
  } };
  const mine = () => { sqlite.exec("INSERT INTO reports (id, owner, title, stamp, updated_at) VALUES ('zzz', 'ana', 'x', 'x', '2027')"); sqlite.prepare("INSERT INTO report_answers (report, position, answer) VALUES ('zzz', 0, ?)").run(syria); sqlite.exec(v2); };
  it("600 empty reports ahead cost a few minutes, not two hours", async () => { fill(600); mine(); expect(await runsUntilTold()).toBeLessThanOrEqual(4); });
  it("and so do 600 reports using the same figure", async () => { fill(600, syria); mine(); expect(await runsUntilTold()).toBeLessThanOrEqual(4); expect(sqlite.prepare("SELECT count(*) AS n FROM alerts WHERE account = 'ben'").get()!.n).toBe(600); });
});

it("3. thousands of unfinished sign-ins don't stop anyone else", async () => {
  // Each from its own address, so the limit for one visitor doesn't step in.
  for (let i = 0; i < 1500; i++) await call("", "POST", "passkey/begin", { purpose: "signin" }, `198.51.${i >> 8}.${i & 255}`);
  const { status, body } = await call<{ options: never }>("", "POST", "passkey/begin", { purpose: "new", name: "Cat" }, "203.0.113.7");
  expect(status).toBe(200);
  const response = await new Authenticator(SITE).create(body.options);
  expect((await call("", "POST", "passkey/finish", { response }, "203.0.113.7")).status).toBe(200);
}, 30_000);

describe("4. a team's only owner", () => {
  beforeEach(() => sqlite.exec("INSERT INTO teams VALUES ('desk', 'Desk', '2027'); INSERT INTO members VALUES ('desk', 'ana', 'owner'), ('desk', 'ben', 'editor'); INSERT INTO invites (token, team, role, expires_at) VALUES ('t', 'desk', 'viewer', '2099')"));
  it("keeps the invitations when leaving or stepping down is refused", async () => {
    expect((await call("ana", "DELETE", "teams/desk/members/ana")).body.error).toBe("last_owner");
    expect((await call("ana", "PATCH", "teams/desk/members/ana", { role: "viewer" })).body.error).toBe("last_owner");
    expect(count("invites")).toBe(1);
  });
  it("still cancels them when someone is really removed", async () => {
    expect((await call("ana", "DELETE", "teams/desk/members/ben")).status).toBe(200);
    expect(count("invites")).toBe(0);
  });
});

describe("5. a saved answer", () => {
  const right = rulesQuery(SYRIA, names, raw.to), TOP = "Which country hosts the most refugees?", top = rulesQuery(TOP, names, raw.to);
  it("can't be saved with a query that answers a different question", async () => {
    const before = count("answers");
    const wrong: [string, RawQuery][] = [[SYRIA, { ...right, from: ["Germany"], living_in: ["Syria"] }], [SYRIA, { ...right, group: "asylum" }], [SYRIA, { ...right, intent: "trend" }], [TOP, { ...top, order: "least" }], [TOP, { ...top, rank_by: "origin" }]];
    for (const [question, query] of wrong) expect(await save(question, query), JSON.stringify(query)).toMatchObject({ status: 422, body: { error: "mismatch" } });
    expect(count("answers")).toBe(before);
  });
  describe("read by the AI", () => {
    const QUESTION = "Which countries saw the biggest increase in Sudanese people since 2023?";
    const ai = async (question: string, query: unknown) => {
      vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => undefined } });
      const res = await askAi({ request: new Request(`${SITE}/api/ask`, { method: "POST", body: JSON.stringify({ question }) }), env: { DB: db, AI: { run: async () => ({ response: JSON.stringify(query) }) } }, waitUntil: () => undefined });
      vi.unstubAllGlobals();
      return (await res.json()) as { query: RawQuery; signature: string };
    };
    it("is saved only with the exact query the AI gave for that question", async () => {
      const read = { ...rulesQuery(QUESTION, names, raw.to), limit: 3 }, { query, signature } = await ai(QUESTION, read);
      expect((await save(QUESTION, query, { signature })).status).toBe(200);
      expect((await save(QUESTION, query)).status).toBe(422);
      expect((await save(QUESTION, { ...query, order: "least" }, { signature })).status).toBe(422);
      expect((await save(QUESTION.replace("biggest", "smallest"), query, { signature })).status).toBe(422);
      for (const bad of ["", "x", 5, null, signature.slice(0, -2)]) expect((await save(QUESTION, query, { signature: bad })).status).toBe(422);
    });
    it("says so when the fixed rules read the question another way, and keeps saying so", async () => {
      const { query, signature } = await ai(TOP, { ...top, order: "least" });
      const answer = (await save(TOP, query, { signature })).body as SavedAnswer;
      expect(answer.doubt).toBe(true);
      expect(((await save(TOP)).body as SavedAnswer).doubt).toBeUndefined();
      const { id } = (await call<{ id: string }>("ana", "POST", "reports", { title: "Syria", answers: [answer.id] })).body;
      sqlite.exec(v2);
      const { stamp } = (await call<Report>("ana", "GET", `reports/${id}`)).body;
      await call("ana", "POST", `reports/${id}/refresh`, { answer: answer.id, stamp });
      expect((await call<Report>("ana", "GET", `reports/${id}`)).body.answers[0]).toMatchObject({ version: 2, doubt: true });
    });
  });
});

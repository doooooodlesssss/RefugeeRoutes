// Publishes made-up revisions and checks who is told, how often, and what happens when the job is stopped anywhere.
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ATTEMPTS, runAlerts, type Alert } from "../server/alerts.ts";
import { saveAnswer, type SavedAnswer } from "../server/answers.ts";
import { handle } from "../server/desk.ts";
import type { Report, SharedReport } from "../server/reports.ts";
import type { Database, Statement } from "../server/stored.ts";
import { fingerprint } from "../server/visit.ts";
import { Dataset, MEASURES } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { rulesQuery } from "../shared/rules.ts";
import { newDatabase, raw, revise, versionOf } from "./database.ts";

const names = new CountryNames(new Dataset(raw)), SITE = "https://site.test";
const SYRIA = "How many Syrians were living in Germany in 2016?", IRAN = "How many Afghans are in Iran?", COLOMBIA = "How many Venezuelans are in Colombia?";
const v2 = revise(raw, ["SYR", "DEU", 0, 2016, 1000]), v3 = revise(v2, ["AFG", "IRN", 0, 2025, 7]), back = revise(v2, ["SYR", "DEU", 0, 2016, -1000]);
const PUBLISH = { v2: versionOf(v2, 2, raw), v3: versionOf(v3, 3, v2), back: versionOf(back, 3, v2) };
const now = new Date("2027-03-04T10:00:00Z");
let sqlite: DatabaseSync, db: Database, syria: string, iran: string, colombia: string;

const save = async (question: string, version = 1) => ((await saveAnswer(db, { question, query: rulesQuery(question, names, raw.to), version }, now)).body as SavedAnswer).id;
/** A signed-in person. Signing in itself is tested in desk.test.ts. */
async function person(id: string) {
  sqlite.prepare("INSERT INTO accounts VALUES (?, ?, ?, '2027')").run(id, id, id);
  sqlite.prepare("INSERT INTO sessions VALUES (?, ?, '2027', '2099')").run(await fingerprint(id), id);
}
async function call<T = Record<string, never>>(who: string, method: string, path: string, body?: unknown) {
  const res = await handle(new Request(`${SITE}/api/desk/${path}`, { method, headers: { origin: SITE, cookie: `__Host-session=${who}` }, body: body ? JSON.stringify(body) : undefined }), path, db, now);
  return { status: res.status, body: (await res.json()) as T };
}
const report = async (who: string, answers: string[], team?: string) => (await call<{ id: string }>(who, "POST", "reports", { title: "Syria", answers, team })).body.id;
const open = async (who: string, id: string) => (await call<Report>(who, "GET", `reports/${id}`)).body;
const unread = async (who: string) => (await call<{ alerts: Alert[] }>(who, "GET", "alerts")).body.alerts;
const alerts = () => sqlite.prepare("SELECT account, report, version FROM alerts ORDER BY account, report, version").all().map((a) => `${a.account} ${a.report} ${a.version}`);
/** Runs the job until it has nothing left to do. */
async function settle(on = db) {
  for (let i = 0; i < 60; i++) { const { checked, finished } = await runAlerts(on, now); if (!checked && !finished) return i; }
  throw new Error("The job never finished");
}

beforeEach(async () => {
  ({ sqlite, db } = newDatabase());
  for (const p of ["ana", "ben", "cat", "dan"]) await person(p);
  sqlite.exec("INSERT INTO teams VALUES ('desk', 'Desk', '2027'); INSERT INTO members VALUES ('desk', 'ana', 'owner'), ('desk', 'ben', 'editor'), ('desk', 'cat', 'viewer')");
  [syria, iran, colombia] = [await save(SYRIA), await save(IRAN), await save(COLOMBIA)];
});

describe("a revision", () => {
  it("alerts everyone who can open an affected report, and nobody else", async () => {
    const team = await report("ben", [iran, syria], "desk"), own = await report("ana", [syria]);
    const unaffected = await report("dan", [iran, colombia]);
    await settle();
    expect(alerts()).toEqual([]);
    sqlite.exec(PUBLISH.v2);
    await settle();
    expect(alerts()).toEqual([`ana ${own} 2`, `ana ${team} 2`, `ben ${team} 2`, `cat ${team} 2`].sort());
    expect((await unread("cat"))[0]).toMatchObject({ report: team, title: "Syria", version: 2, changes: [{ question: SYRIA, before: expect.stringContaining("375,122"), after: expect.stringContaining("376,122") }] });
    expect((await open("dan", unaffected)).answers.every((a) => a.revised === null)).toBe(true);
  });
  it("gives one alert for a report with several changed figures", async () => {
    const id = await report("ana", [syria, iran, colombia]);
    sqlite.exec(PUBLISH.v2); sqlite.exec(PUBLISH.v3);
    await settle();
    // Two versions arrived before the job ran, so they are told together.
    expect(alerts()).toEqual([`ana ${id} 3`]);
    expect((await unread("ana"))[0].changes.map((c) => c.question).sort()).toEqual([IRAN, SYRIA].sort());
  });
  it("is only told once, and the next revision only tells what is new", async () => {
    const id = await report("ana", [syria, iran]);
    sqlite.exec(PUBLISH.v2);
    await settle();
    expect(await settle()).toBe(0);
    await call("ana", "POST", `alerts/${id}/read`, { version: 2, told: 1 });
    expect(await unread("ana")).toEqual([]);
    sqlite.exec(PUBLISH.v3);
    await settle();
    expect((await unread("ana")).map((a) => a.changes.map((c) => c.question))).toEqual([[IRAN]]);
    expect(alerts()).toHaveLength(2);
  });
  it("tells people when a figure is changed back", async () => {
    const id = await report("ana", [syria]);
    sqlite.exec(PUBLISH.v2); await settle();
    expect((await open("ana", id)).answers[0].revised).toMatchObject({ version: 2, sentence: expect.stringContaining("376,122") });
    sqlite.exec(PUBLISH.back); await settle();
    expect((await unread("ana"))[0]).toMatchObject({ version: 3, changes: [{ before: expect.stringContaining("376,122"), after: expect.stringContaining("375,122") }] });
    expect((await open("ana", id)).answers[0].revised).toBeNull();
  });
  it("counts a figure in an answer's note", async () => {
    await report("ana", [syria]);
    sqlite.exec(versionOf(revise(raw, ["SYR", "DEU", MEASURES.indexOf("asylum"), 2016, 5]), 2, raw));
    await settle();
    const [{ changes: [change] }] = await unread("ana");
    expect(change.before).toMatch(/375,122.*100,527/);
    expect(change.after).toMatch(/375,122.*100,532/);
  });
  it("reaches readers of a shared link too", async () => {
    const id = await report("ana", [syria]), { share } = (await call<{ share: string }>("ana", "POST", `reports/${id}/share`, { on: true })).body;
    sqlite.exec(PUBLISH.v2); await settle();
    expect((await call<SharedReport>("", "GET", `shared/${share}`)).body.answers[0].revised!.sentence).toContain("376,122");
  });
  it("is noticed when an old answer is added later, but not when a report is only renamed", async () => {
    const id = await report("ana", [colombia]);
    sqlite.exec(PUBLISH.v2); await settle();
    const edit = async (answers: string[], title = "Syria") => call("ana", "PUT", `reports/${id}`, { title, answers, stamp: (await open("ana", id)).stamp });
    await edit([colombia], "Colombia");
    expect(await settle()).toBe(0);
    await edit([colombia, syria]); await settle();
    expect(alerts()).toEqual([`ana ${id} 2`]);
    // Changing the order afterwards doesn't bring it up again.
    await call("ana", "POST", `alerts/${id}/read`, { version: 2, told: 1 });
    await edit([syria, colombia]); await settle();
    expect(await unread("ana")).toEqual([]);
    expect((await open("ana", id)).answers[0].revised).not.toBeNull();
  });
  it("doesn't alert someone about changes from before they joined, or after they left", async () => {
    await report("ana", [syria], "desk");
    sqlite.exec(PUBLISH.v2); await settle();
    sqlite.exec("INSERT INTO members VALUES ('desk', 'dan', 'viewer'); DELETE FROM members WHERE account = 'cat'");
    await settle();
    expect(await unread("dan")).toEqual([]);
    expect(await unread("cat")).toEqual([]);
  });
});

describe("stopping the job", () => {
  /** A database that fails at the nth call, either before it happens or just after. */
  function failing(n: number, when: "before" | "after"): { db: Database; calls: () => number } {
    let calls = 0;
    const guard = async <T,>(work: () => Promise<T>) => {
      const mine = ++calls;
      if (mine === n && when === "before") throw new Error("stopped");
      const result = await work();
      if (mine >= n) throw new Error("stopped");
      return result;
    };
    const wrap = (s: Statement): Statement => Object.assign(Object.create(s) as Statement, {
      bind: (...v: unknown[]) => wrap(s.bind(...v)), all: () => guard(() => s.all()), first: () => guard(() => s.first()), run: () => guard(() => s.run()), inner: s,
    });
    return { db: { prepare: (sql) => wrap(db.prepare(sql)), batch: (all) => guard(() => db.batch(all.map((s) => (s as unknown as { inner: Statement }).inner))) }, calls: () => calls };
  }

  it("anywhere at all still ends with one alert each", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const team = await report("ben", [iran, syria], "desk"), own = await report("ana", [syria, colombia]);
    await report("dan", [iran]);
    sqlite.exec(PUBLISH.v2);
    const reset = () => sqlite.exec("DELETE FROM alerts; DELETE FROM revisions; DELETE FROM checks; UPDATE reports SET checked = 0");
    const state = () => JSON.stringify([alerts(), sqlite.prepare("SELECT * FROM revisions").all(), sqlite.prepare("SELECT id, checked FROM reports").all()]);
    await settle();
    const right = state();
    expect(alerts()).toEqual([`ana ${own} 2`, `ana ${team} 2`, `ben ${team} 2`, `cat ${team} 2`].sort());
    let stops = 0;
    for (const when of ["before", "after"] as const) {
      for (let n = 1; ; n++) {
        reset();
        const broken = failing(n, when);
        // Every run after the stop fails too, until the database is back.
        let finished = false;
        try { await settle(broken.db); finished = true; } catch { /* the stop */ }
        if (broken.calls() < n) { expect(finished).toBe(true); break; }
        await settle();
        expect(state(), `stopped ${when} call ${n}`).toBe(right);
        stops++;
      }
    }
    expect(stops).toBeGreaterThan(40);
  });
  it("and running it twice at once doesn't send anything twice", async () => {
    const id = await report("ana", [syria, iran]);
    sqlite.exec(PUBLISH.v2);
    await Promise.all([runAlerts(db, now), runAlerts(db, now)]);
    await settle();
    expect(alerts()).toEqual([`ana ${id} 2`]);
  });
  it("one answer that can't be checked doesn't hold up the rest, and the report says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const id = await report("ana", [iran, syria]);
    sqlite.prepare("UPDATE answers SET query = '{\"broken\":' WHERE id = ?").run(iran);
    sqlite.exec(PUBLISH.v2);
    // While it might still work next time, nobody is told half the story.
    expect((await runAlerts(db, now)).checked).toBe(2);
    expect(alerts()).toEqual([]);
    await settle();
    expect(sqlite.prepare("SELECT attempts FROM checks WHERE answer = ?").get(iran)!.attempts).toBe(MAX_ATTEMPTS);
    expect(alerts()).toEqual([`ana ${id} 2`]);
    sqlite.prepare("UPDATE answers SET query = ? WHERE id = ?").run(sqlite.prepare("SELECT query FROM answers WHERE id = ?").get(syria)!.query as string, iran);
    expect((await open("ana", id)).answers.map((a) => a.unchecked)).toEqual([2, null]);
  });
});

describe("using the new figure", () => {
  it("swaps in a new saved answer and leaves the old one alone", async () => {
    const id = await report("ben", [iran, syria], "desk");
    sqlite.exec(PUBLISH.v2); await settle();
    const { stamp } = await open("ben", id), body = { answer: syria, stamp };
    expect((await call("cat", "POST", `reports/${id}/refresh`, body)).status).toBe(403);
    expect((await call("dan", "POST", `reports/${id}/refresh`, body)).status).toBe(404);
    expect((await call("ben", "POST", `reports/${id}/refresh`, { ...body, stamp: "old" })).status).toBe(409);
    expect((await call("ben", "POST", `reports/${id}/refresh`, body)).status).toBe(200);
    const { answers } = await open("ben", id);
    expect(answers.map((a) => [a.question, a.version])).toEqual([[IRAN, 1], [SYRIA, 2]]);
    expect(answers[1]).toMatchObject({ figure: 376122, revised: null });
    expect(answers[1].id).toBe(await save(SYRIA, 2));
    expect(sqlite.prepare("SELECT figure FROM answers WHERE id = ?").get(syria)!.figure).toBe(375122);
    expect(await settle()).toBe(0);
  });
  it("doesn't leave the same answer in twice", async () => {
    sqlite.exec(PUBLISH.v2);
    const fresh = await save(SYRIA, 2), id = await report("ana", [syria, fresh]);
    await settle();
    expect((await call("ana", "POST", `reports/${id}/refresh`, { answer: syria, stamp: (await open("ana", id)).stamp })).status).toBe(200);
    expect((await open("ana", id)).answers.map((a) => a.id)).toEqual([fresh]);
  });
});

it("reads very little when there is nothing to do, always through an index", async () => {
  for (let i = 0; i < 3; i++) await report("ana", [syria]);
  await settle();
  const seen = db as ReturnType<typeof newDatabase>["db"];
  seen.asked.length = 0;
  await runAlerts(db, now);
  expect(seen.asked).toHaveLength(2);
  sqlite.exec(PUBLISH.v2);
  await settle(); await call("ana", "GET", "alerts");
  for (const { sql, values } of seen.asked) {
    const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map((r) => String(r.detail));
    expect(plan.filter((p) => p.startsWith("SCAN") && !/person|due|CONSTANT|\(subquery/.test(p)), sql).toEqual([]);
  }
});

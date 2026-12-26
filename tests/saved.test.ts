// Runs the real tables, loader and API code on SQLite, which is what the live database (D1) is built on.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestGet } from "../functions/api/answers/[id].ts";
import { onRequestPost } from "../functions/api/answers/index.ts";
// @ts-expect-error plain JavaScript, checked by the tests below
import { seriesOf, versionSql } from "../pipeline/database.mjs";
import { DAILY_LIMIT, readAnswer, saveAnswer, type SavedAnswer } from "../server/answers.ts";
import { answerFrom, findVersion, type Database, type Statement } from "../server/stored.ts";
import { runQuery } from "../shared/answer.ts";
import { Dataset, type RawDataset } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { interpret, type RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const raw: RawDataset = JSON.parse(readFileSync(file("public/data/refugees.json"), "utf8"));
const data = new Dataset(raw), names = new CountryNames(data);
const V1 = { id: 1, downloaded: "2026-12-26", hash: "one" }, V2 = { id: 2, downloaded: "2027-07-03", hash: "two" };
const first: { sql: string; rows: number; inserted: number } = versionSql(raw, V1, null);

/** Syrians in Germany in 2016 go up by 1,000. */
const revised = structuredClone(raw);
const pair = revised.series.find(([o, h, m]) => raw.countries[o].iso === "SYR" && raw.countries[h].iso === "DEU" && m === 0)!;
pair[4 + 2016 - raw.from - pair[3]] += 1000;
const second: typeof first = versionSql(revised, V2, raw);

/** The small part of D1's interface the server uses. */
function d1(sqlite: DatabaseSync): Database & { asked: { sql: string; values: SQLInputValue[] }[] } {
  const asked: { sql: string; values: SQLInputValue[] }[] = [];
  const prepare = (sql: string, values: SQLInputValue[] = []): Statement => ({
    bind: (...v) => prepare(sql, v as SQLInputValue[]),
    all: async <T,>() => { asked.push({ sql, values }); return { results: sqlite.prepare(sql).all(...values) as T[] }; },
    first: async <T,>() => { asked.push({ sql, values }); return (sqlite.prepare(sql).get(...values) as T) ?? null; },
    run: async () => { asked.push({ sql, values }); return sqlite.prepare(sql).run(...values); },
  });
  return { prepare, batch: async <T,>(all: Statement[]) => Promise.all(all.map((s) => s.all<T>())), asked };
}
let sqlite: DatabaseSync, db: ReturnType<typeof d1>;
beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const f of readdirSync(file("migrations/")).sort()) sqlite.exec(readFileSync(file(`migrations/${f}`), "utf8"));
  sqlite.exec(first.sql);
  db = d1(sqlite);
});
const save = (question: string, over: Record<string, unknown> = {}, now?: Date) => saveAnswer(db, { question, query: rulesQuery(question, names, data.to), version: 1, ...over }, now);
const saved = async (...args: Parameters<typeof save>) => { const { status, body } = await save(...args); expect(body).not.toHaveProperty("error"); expect(status).toBe(200); return body as SavedAnswer; };
const inUse = (version: number) => new Map(sqlite.prepare("SELECT * FROM series WHERE from_version <= ? AND (to_version IS NULL OR to_version > ?)").all(version, version)
  .map((r) => [`${r.grp}|${r.origin}|${r.host}`, { firstYear: r.first_year, vals: r.vals }]));

describe("the database", () => {
  it("gives exactly the browser's answer to every test question", async () => {
    const { version, names: storedNames } = (await findVersion(db, 1))!;
    let compared = 0;
    for (const set of ["dev", "held-out"]) {
      for (const { question } of JSON.parse(readFileSync(file(`eval/questions/${set}.json`), "utf8")) as { question: string }[]) {
        const query = rulesQuery(question, names, data.to), read = interpret(query, question, data, names);
        const want = read.kind === "query" ? { query: read.query, answer: runQuery(read.query, data) } : read;
        expect(await answerFrom(db, version, storedNames, query, question), question).toEqual(want);
        if (read.kind === "query") compared++;
      }
    }
    expect(compared).toBeGreaterThan(100);
  });
  it("finds figures with an index, never by reading the whole table", async () => {
    for (const q of ["How many Syrians were living in Germany in 2016?", "Which country hosts the most refugees?", "Where do most refugees in Germany come from?", "How have refugee numbers changed over time?"]) await saved(q);
    const reads = db.asked.filter(({ sql }) => sql.includes("FROM series"));
    expect(reads.length).toBeGreaterThan(4);
    for (const { sql, values } of reads) {
      const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map((r) => r.detail).join("; ");
      expect(plan, sql).toMatch(/^SEARCH series/);
      expect(sqlite.prepare(sql).all(...values).length).toBeLessThan(500);
    }
  });
  it("keeps old versions, and only writes the rows a revision changes", () => {
    sqlite.exec(second.sql);
    // The pair, its total by origin, its total by host and the world total.
    expect(second.inserted).toBe(4);
    expect(inUse(1)).toEqual(seriesOf(raw));
    expect(inUse(2)).toEqual(seriesOf(revised));
  });
  it("comes out the same if loading is interrupted and run again", () => {
    sqlite.exec(second.sql.split("\n").slice(0, 3).join("\n"));
    expect(sqlite.prepare("SELECT max(id) AS id FROM versions").get()!.id).toBe(1);
    sqlite.exec(second.sql); sqlite.exec(second.sql);
    expect(inUse(1)).toEqual(seriesOf(raw));
    expect(inUse(2)).toEqual(seriesOf(revised));
  });
});

describe("a saved answer", () => {
  const Q = "How many Syrians were living in Germany in 2016?";
  it("records its question, figure, source and data version", async () => {
    const figure = data.total("refugees", 2016, { origins: ["SYR"], hosts: ["DEU"] });
    const answer = await saved(Q);
    expect(answer).toMatchObject({ question: Q, figure, unit: "people", version: 1, downloaded: "2026-12-26", source: "UNHCR figures from the UNHCR Refugee Data Finder, downloaded on 2026-12-26." });
    expect(answer.sentence).toContain(figure.toLocaleString("en"));
    expect((await readAnswer(db, answer.id)).body).toEqual(answer);
  });
  it("names every organisation behind the figure", async () => {
    expect((await saved("How many Palestinians are in Jordan?")).source).toMatch(/^UNHCR and UNRWA/);
    expect((await saved("How many refugees per person does Lebanon have?")).source).toContain("World Bank");
  });
  it("is about the country the sentence names", async () => {
    expect((await saved("Which country ranked 4th in total refugees in 2016?")).figure).toBe(979435);
  });
  it("keeps its figure when a later version changes it", async () => {
    const old = await saved(Q);
    sqlite.exec(second.sql);
    const now = await saved(Q, { version: 2 });
    expect(now.figure).toBe(old.figure + 1000);
    expect(now.id).not.toBe(old.id);
    expect((await readAnswer(db, old.id)).body).toEqual(old);
    // Saving from a page that is still showing version 1 records what that page showed.
    expect((await saved(Q)).id).toBe(old.id);
  });
  it("gets one link however often it is saved", async () => {
    const ids = await Promise.all([saved(Q), saved(Q), saved(`  ${Q.replace(" ", "   ")} `)]);
    expect(new Set(ids.map((a) => a.id)).size).toBe(1);
    expect(sqlite.prepare("SELECT count(*) AS n FROM answers").get()!.n).toBe(1);
  });
});

describe("what can't be saved", () => {
  const Q = "How many Syrians were living in Germany in 2016?";
  const count = () => sqlite.prepare("SELECT count(*) AS n FROM answers").get()!.n;
  it("a figure or sentence sent by the browser", async () => {
    const answer = await saved(Q, { figure: 1, sentence: "Made up", source: "Me" });
    expect(answer.figure).toBeGreaterThan(100_000);
    expect(JSON.stringify(answer)).not.toContain("Made up");
  });
  it("a query that doesn't match its question", async () => {
    const other: RawQuery = rulesQuery("How many Afghans are in Iran?", names, data.to);
    expect(await save(Q, { query: other })).toMatchObject({ status: 422, body: { error: "no_answer" } });
  });
  it("anything that could be about a person, or a link", async () => {
    for (const extra of ["named Ahmed", "ahmed", "+491701234567", "a@b.org", "https://bad.example", "<b>hi</b>", "who is my neighbour"]) {
      expect(await save(`How many Syrians are in Germany ${extra}`), extra).toMatchObject({ status: 422, body: { error: "unknown_word" } });
    }
    expect(count()).toBe(0);
  });
  it("a version that isn't there, or nonsense", async () => {
    expect((await save(Q, { version: 9 })).status).toBe(409);
    for (const junk of [null, 5, "x", {}, { question: Q }, { question: Q, query: {}, version: "1" }, { question: "x".repeat(201), query: {}, version: 1 }]) expect((await saveAnswer(db, junk)).status, JSON.stringify(junk)).toBe(400);
    for (const junk of [{ intent: "drop table" }, { intent: "total", group: "'; DROP TABLE answers" }, { intent: "total", from: ["*"] }, []]) expect((await save(Q, { query: junk })).status).toBe(422);
    expect(count()).toBe(0);
  });
  it("more than a day's limit, and it starts again the next day", async () => {
    const fill = sqlite.prepare("INSERT INTO answers VALUES (?, '', '{}', '', 0, '', '{}', '', 1, '2027-01-05T10:00:00.000Z')");
    const before = await saved(Q, {}, new Date("2027-01-04T10:00:00Z"));
    for (let i = 0; i < DAILY_LIMIT; i++) fill.run(`fill${i}`);
    const Other = "How many Afghans are in Iran?";
    expect((await save(Other, {}, new Date("2027-01-05T12:00:00Z"))).status).toBe(429);
    expect((await saved(Q, {}, new Date("2027-01-05T12:00:00Z"))).id).toBe(before.id);
    expect((await save(Other, {}, new Date("2027-01-06T00:00:01Z"))).status).toBe(200);
  });
  it("and nothing about the visitor is ever stored", () => {
    const columns = sqlite.prepare("SELECT name FROM pragma_table_info('answers')").all().map((c) => c.name);
    expect(columns).toEqual(["id", "question", "query", "sentence", "figure", "unit", "details", "source", "version", "created_at"]);
  });
});

describe("the web address", () => {
  const post = (body: string, origin = "https://site.test", env: { DB?: Database } = { DB: db }) => onRequestPost({ request: new Request("https://site.test/api/answers", { method: "POST", headers: { origin }, body }), env, params: {} });
  const good = JSON.stringify({ question: "How many Afghans are in Iran?", query: rulesQuery("How many Afghans are in Iran?", names, data.to), version: 1 });
  it("saves and reads back, and lets a saved answer be cached for good", async () => {
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { id } = (await res.json()) as SavedAnswer;
    const get = (x: string) => onRequestGet({ request: new Request(`https://site.test/api/answers/${x}`), env: { DB: db }, params: { id: x } });
    expect((await get(id)).headers.get("cache-control")).toContain("immutable");
    const missing = await get("nothere");
    expect([missing.status, missing.headers.get("cache-control")]).toEqual([404, "no-store"]);
  });
  it("turns away other sites, huge bodies and broken ones", async () => {
    expect((await post(good, "https://elsewhere.test")).status).toBe(403);
    expect((await post(good, "null")).status).toBe(403);
    expect((await post("x".repeat(5000))).status).toBe(413);
    expect((await post("{")).status).toBe(400);
  });
  it("says so plainly when the database is missing or fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await post(good, undefined, {})).status).toBe(503);
    const broken = { ...db, prepare: () => { throw new Error("secret detail"); } };
    const res = await post(good, undefined, { DB: broken });
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("secret");
  });
});

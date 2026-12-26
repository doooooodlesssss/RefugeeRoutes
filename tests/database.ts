// The live database (D1) is built on SQLite, so tests use the real tables and loader on SQLite.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
// @ts-expect-error plain JavaScript, checked by the tests
import { versionSql } from "../pipeline/database.mjs";
import type { Database, Statement } from "../server/stored.ts";
import type { RawDataset } from "../shared/data.ts";

export const file = (path: string) => new URL(`../${path}`, import.meta.url);
export const raw: RawDataset = JSON.parse(readFileSync(file("public/data/refugees.json"), "utf8"));
export const V1 = { id: 1, downloaded: "2026-12-26", hash: "one" };
const first: { sql: string } = versionSql(raw, V1, null);

/** A copy of the figures with some of them changed: [from, living in, group, year, add]. */
export function revise(base: RawDataset, ...edits: [string, string, number, number, number][]): RawDataset {
  const next = structuredClone(base);
  for (const [from, host, group, year, add] of edits) {
    const pair = next.series.find(([o, h, m]) => base.countries[o].iso === from && base.countries[h].iso === host && m === group)!;
    pair[4 + year - base.from - pair[3]] += add;
  }
  return next;
}
export const versionOf = (dataset: RawDataset, id: number, before: RawDataset): string => versionSql(dataset, { id, downloaded: `2027-0${id}-03`, hash: `v${id}` }, before).sql;

/** The small part of D1's interface the server uses. Like D1, a batch happens completely or not at all. */
export function d1(sqlite: DatabaseSync): Database & { asked: { sql: string; values: SQLInputValue[] }[] } {
  const asked: { sql: string; values: SQLInputValue[] }[] = [], ready = new Map<Statement, () => unknown[]>();
  const prepare = (sql: string, values: SQLInputValue[] = []): Statement => {
    const all = () => { asked.push({ sql, values }); return sqlite.prepare(sql).all(...values); };
    const statement: Statement = {
      bind: (...v) => prepare(sql, v as SQLInputValue[]),
      all: async <T,>() => ({ results: all() as T[] }),
      first: async <T,>() => (all()[0] as T) ?? null,
      run: async () => all(),
    };
    ready.set(statement, all);
    return statement;
  };
  const batch = async <T,>(statements: Statement[]) => {
    sqlite.exec("BEGIN");
    try { const results = statements.map((s) => ({ results: ready.get(s)!() as T[] })); sqlite.exec("COMMIT"); return results; } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  };
  return { prepare, batch, asked };
}

export function newDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  for (const f of readdirSync(file("migrations/")).sort()) sqlite.exec(readFileSync(file(`migrations/${f}`), "utf8"));
  sqlite.exec(first.sql);
  return { sqlite, db: d1(sqlite) };
}

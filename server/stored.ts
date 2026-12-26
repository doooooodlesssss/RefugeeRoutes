// Runs the same question checks and answer code as the browser, on figures read from the database.
import { runQuery, type Answer } from "../shared/answer.ts";
import { Dataset, type Filter, type Measure, type RawDataset, type Role } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { interpret, type Interpretation, type Query, type RawQuery } from "../shared/query.ts";

export type Statement = { bind(...values: unknown[]): Statement; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> };
export type Database = { prepare(sql: string): Statement; batch<T>(statements: Statement[]): Promise<{ results: T[] }[]> };

type SeriesRow = { origin: string; host: string; first_year: number; vals: string };
type Need = { key: string; sql: string; values: unknown[] };
export type Version = { id: number; downloaded: string; meta: Pick<RawDataset, "from" | "to" | "reportedSince"> & { countries: { iso: string; name: string }[] } };

const CONTEXT = "residents and income";

/** Stands in for the full dataset. It notes which figures it was asked for and doesn't have, so they can be fetched together. */
class StoredDataset extends Dataset {
  private readonly rows = new Map<string, { iso: string; first: number; values: number[] }[]>();
  private hasContext = false;
  needs = new Map<string, Need>();

  constructor(version: Version) {
    super({
      ...version.meta, fetched: version.downloaded, version: version.id, measures: [], series: [], residents: {}, income: {},
      countries: version.meta.countries.map((c) => ({ ...c, region: null, map: null, at: null })),
    });
  }

  private rowsFor(role: Role, measure: Measure, filter: Filter) {
    const values: unknown[] = [measure];
    const side = (column: Role, wanted: readonly string[] | undefined) => {
      if (!wanted?.length) return column === role ? `${column} <> '*'` : `${column} = '*'`;
      values.push(...wanted);
      return `${column} IN (${wanted.map(() => "?").join(", ")})`;
    };
    const where = `grp = ? AND ${side("origin", filter.origins)} AND ${side("host", filter.hosts)}`;
    const key = JSON.stringify([role, where, values]);
    const rows = this.rows.get(key);
    if (!rows) this.needs.set(key, { key, values, sql: `SELECT origin, host, first_year, vals FROM series WHERE ${where}` });
    return rows ?? [];
  }

  override groupBy(role: Role, measure: Measure, year: number, filter: Filter = {}): Map<string, number> {
    const sums = new Map<string, number>();
    for (const { iso, first, values } of this.rowsFor(role, measure, filter)) {
      const value = values[year - first] ?? 0;
      if (value) sums.set(iso, (sums.get(iso) ?? 0) + value);
    }
    return sums;
  }

  override total(measure: Measure, year: number, filter: Filter = {}): number {
    // With one side named, group by it. The other side is then a ready-made total, or named too.
    const role: Role = filter.origins?.length ? "origin" : "host";
    if (!filter.origins?.length && !filter.hosts?.length) return this.everyone(measure, year);
    return [...this.groupBy(role, measure, year, filter).values()].reduce((a, b) => a + b, 0);
  }
  private everyone(measure: Measure, year: number): number {
    return this.groupBy("host", measure, year, { origins: ["*"], hosts: ["*"] }).get("*") ?? 0;
  }

  private context(): boolean {
    if (!this.hasContext) this.needs.set(CONTEXT, { key: CONTEXT, values: [], sql: "SELECT grp AS origin, host, first_year, vals FROM series WHERE grp IN ('residents', 'income')" });
    return this.hasContext;
  }
  override residents(iso: string, year: number) { return this.context() ? super.residents(iso, year) : null; }
  override income(iso: string, year: number) { return this.context() ? super.income(iso, year) : null; }

  async fetch(db: Database, version: number): Promise<void> {
    const needs = [...this.needs.values()];
    this.needs = new Map();
    const results = await db.batch<SeriesRow>(needs.map(({ sql, values }) => db.prepare(`${sql} AND from_version <= ? AND (to_version IS NULL OR to_version > ?)`).bind(...values, version, version)));
    needs.forEach(({ key }, i) => {
      const rows = results[i].results;
      if (key === CONTEXT) {
        for (const r of rows) {
          const table = r.origin === "residents" ? this.residentTable : this.incomeTable;
          const values: (number | null)[] = this.years.map(() => null);
          (JSON.parse(r.vals) as number[]).forEach((v, y) => { values[r.first_year + y - this.from] = v || null; });
          table[r.host] = values;
        }
        this.hasContext = true;
      } else {
        const role = (JSON.parse(key) as [Role])[0];
        this.rows.set(key, rows.map((r) => ({ iso: r[role], first: r.first_year, values: JSON.parse(r.vals) as number[] })));
      }
    });
  }
}

type VersionRow = { id: number; downloaded: string; hash: string; meta: string };
const versionRow = (db: Database, id: number) => db.prepare("SELECT id, downloaded, hash, meta FROM versions WHERE id = ?").bind(id).first<VersionRow>();
const toVersion = (row: VersionRow): Version => ({ id: row.id, downloaded: row.downloaded, meta: JSON.parse(row.meta) });

export async function readVersion(db: Database, id: number): Promise<Version | null> {
  const row = await versionRow(db, id);
  return row && toVersion(row);
}

// A published version never changes, so its country names are only worked out once.
const known = new Map<string, { version: Version; names: CountryNames }>();
export async function findVersion(db: Database, id: number): Promise<{ version: Version; names: CountryNames } | null> {
  const row = await versionRow(db, id);
  if (!row) return null;
  let found = known.get(row.hash);
  if (!found) {
    const version = toVersion(row);
    found = { version, names: new CountryNames(new StoredDataset(version)) };
    known.set(row.hash, found);
  }
  return found;
}

const MAX_ROUNDS = 8;
/** Runs code written for the full dataset, fetching only the figures it asks for. */
export async function runOn<T>(db: Database, version: Version, work: (data: Dataset) => T): Promise<T> {
  const data = new StoredDataset(version);
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let result: { value: T } | null = null, failure: unknown;
    try { result = { value: work(data) }; } catch (error) { failure = error; }
    // Anything worked out while a figure was missing is thrown away.
    if (data.needs.size) { await data.fetch(db, version.id); continue; }
    if (!result) throw failure;
    return result.value;
  }
  throw new Error("The query kept asking for more figures");
}

export type Answered = { query: Query; answer: Answer } | Exclude<Interpretation, { kind: "query" }>;
export const answerFrom = (db: Database, version: Version, names: CountryNames, raw: RawQuery, question: string): Promise<Answered> =>
  runOn(db, version, (data) => {
    const read = interpret(raw, question, data, names);
    return read.kind === "query" ? { query: read.query, answer: runQuery(read.query, data) } : read;
  });

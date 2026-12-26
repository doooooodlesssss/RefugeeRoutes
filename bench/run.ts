// Times the same five queries on MongoDB without indexes, MongoDB with indexes, and this site's own code.
//   docker run --rm -p 27017:27017 mongo:8
//   npm run bench
// Set MONGODB_URL to use another server. It only touches a database called refugee_routes_bench.
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { gunzipSync } from "node:zlib";
import { MongoClient, type Collection, type Document } from "mongodb";
import { Dataset, type Filter, type Role } from "../shared/data.ts";

const REPEATS = 100, WARM_UP = 10;
const file = (path: string) => new URL(path, import.meta.url);

const [header, ...lines] = gunzipSync(readFileSync(file("../data/population.csv.gz"))).toString().trim().split("\n");
const columns = header.split(",");
const rows = lines.map((line) => Object.fromEntries(line.split(",").map((v, i) => [columns[i], ["origin", "host"].includes(columns[i]) ? v : v === "" ? null : Number(v)])));
const data = new Dataset(JSON.parse(readFileSync(file("../public/data/refugees.json"), "utf8")));

type Result = Record<string, number>;
type Test = { name: string; mongo: Document[]; site: () => Result };
const people = { $sum: "$refugees" };
const group = (match: Document, key: string): Document[] => [{ $match: match }, { $group: { _id: `$${key}`, people } }, { $match: { people: { $gt: 0 } } }];
const by = (role: Role, year: number, filter: Filter = {}) => () => Object.fromEntries(data.groupBy(role, "refugees", year, filter));
const tests: Test[] = [
  { name: "Syrians in Germany, 2016", mongo: group({ origin: "SYR", host: "DEU", year: 2016 }, "host"), site: by("host", 2016, { origins: ["SYR"], hosts: ["DEU"] }) },
  { name: "Where Sudanese refugees live, 2025", mongo: group({ origin: "SDN", year: 2025 }, "host"), site: by("host", 2025, { origins: ["SDN"] }) },
  { name: "Where refugees in Germany are from, 2025", mongo: group({ host: "DEU", year: 2025 }, "origin"), site: by("origin", 2025, { hosts: ["DEU"] }) },
  { name: "Every host country, 2025", mongo: group({ year: 2025 }, "host"), site: by("host", 2025) },
  { name: "Afghans in Iran, every year", mongo: group({ origin: "AFG", host: "IRN" }, "year"), site: () => Object.fromEntries(data.trend("refugees", { origins: ["AFG"], hosts: ["IRN"] }).filter((p) => p.value).map((p) => [p.year, p.value])) },
];

const same = (a: Result, b: Result) => { const keys = Object.keys(a); return keys.length > 0 && keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]); };
async function time(run: () => unknown) {
  for (let i = 0; i < WARM_UP; i++) await run();
  const times: number[] = [];
  for (let i = 0; i < REPEATS; i++) { const start = performance.now(); await run(); times.push(performance.now() - start); }
  times.sort((a, b) => a - b);
  return { median: times[REPEATS / 2], p95: times[Math.floor(REPEATS * 0.95)] };
}

const client = await MongoClient.connect(process.env.MONGODB_URL ?? "mongodb://localhost:27017", { serverSelectionTimeoutMS: 3000 })
  .catch(() => { throw new Error("No MongoDB found. Start one with: docker run --rm -p 27017:27017 mongo:8"); });
const db = client.db("refugee_routes_bench");
await db.dropDatabase();
const plain = db.collection("plain"), indexed = db.collection("indexed");
await Promise.all([plain.insertMany(rows.map((r) => ({ ...r }))), indexed.insertMany(rows.map((r) => ({ ...r })))]);
await indexed.createIndexes([{ key: { origin: 1, host: 1, year: 1 } }, { key: { origin: 1, year: 1 } }, { key: { host: 1, year: 1 } }, { key: { year: 1 } }]);
const ask = (c: Collection, t: Test) => c.aggregate(t.mongo).toArray();

const queries = [];
for (const t of tests) {
  const want = t.site();
  for (const c of [plain, indexed]) {
    const got = Object.fromEntries((await ask(c, t)).map((d) => [d._id, d.people]));
    if (!same(want, got)) throw new Error(`${t.name}: MongoDB and the site gave different answers`);
  }
  const [a, b, c] = [await time(() => ask(plain, t)), await time(() => ask(indexed, t)), await time(t.site)];
  queries.push({ name: t.name, plain: a.median, indexed: b.median, browser: c.median, p95: { plain: a.p95, indexed: b.p95, browser: c.p95 } });
}
const { version } = await db.admin().serverInfo();
await db.dropDatabase();
await client.close();

const round = (_: string, v: unknown) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(4)) : v);
writeFileSync(file("../public/data/bench.json"), JSON.stringify({ date: new Date().toISOString().slice(0, 10), machine: `${cpus()[0].model}, with MongoDB ${version} on the same computer`, rows: rows.length, repeats: REPEATS, queries }, round) + "\n");
console.table(queries.map((q) => ({ query: q.name, "MongoDB ms": q.plain.toFixed(2), "indexed ms": q.indexed.toFixed(2), "site ms": q.browser.toFixed(4) })));

// Downloads every origin/host row UNHCR publishes, plus UNRWA and World Bank figures,
// into pipeline/.cache. Each year is its own request; four run at a time.
// Usage: node pipeline/fetch.mjs [--from 2000] [--to 2025] [--fresh]
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { from: { type: "string", default: "2000" }, to: { type: "string" }, fresh: { type: "boolean" } },
});
const FROM = Number(values.from);
const UNHCR = "https://api.unhcr.org/population/v1";
const WORLD_BANK = "https://api.worldbank.org/v2/country/all/indicator";
const CACHE = new URL("./.cache/", import.meta.url);
mkdirSync(CACHE, { recursive: true });

async function getJson(url, attempt = 1) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (error) {
    if (attempt === 4) throw new Error(`${url} failed after 4 tries: ${error.message}`);
    await new Promise((done) => setTimeout(done, 2000 * attempt));
    return getJson(url, attempt + 1);
  }
}

async function getAllPages(path) {
  const items = [];
  for (let page = 1, last = 1; page <= last; page++) {
    const body = await getJson(`${UNHCR}/${path}&limit=10000&page=${page}`);
    if (!Array.isArray(body.items)) throw new Error(`${path}: no items in the response`);
    items.push(...body.items);
    last = body.maxPages;
  }
  return items;
}

async function saveOnce(name, load) {
  const file = new URL(name, CACHE);
  if (existsSync(file) && !values.fresh) return JSON.parse(readFileSync(file, "utf8"));
  const data = await load();
  const partial = new URL(`${name}.part`, CACHE);
  writeFileSync(partial, JSON.stringify(data));
  renameSync(partial, file);
  return data;
}

// UNHCR publishes year-end figures the following June, and mid-year figures before that.
// Mid-year counts are labelled with the same year, so a partial year looks complete.
// Only take a year once its year-end release is out.
function latestYear() {
  if (values.to) return Number(values.to);
  const now = new Date();
  return now.getUTCFullYear() - (now.getUTCMonth() >= 6 ? 1 : 2);
}

const TO = latestYear();
const years = Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i);

const jobs = [
  ...years.map((y) => [`population-${y}.json`, () =>
    getAllPages(`population/?yearFrom=${y}&yearTo=${y}&coo_all=true&coa_all=true`)]),
  // Totals added up by UNHCR's server, used by check.mjs to catch missing rows.
  ["totals.json", () => getAllPages(`population/?yearFrom=${FROM}&yearTo=${TO}`)],
  ["unrwa.json", () => getAllPages(`unrwa/?yearFrom=${FROM}&yearTo=${TO}&coa_all=true`)],
  ["countries.json", () => getAllPages("countries/?")],
  ...[["residents", "SP.POP.TOTL"], ["income", "NY.GDP.PCAP.CD"]].map(([name, code]) => [`${name}.json`, async () => {
    const [meta, rows] = await getJson(`${WORLD_BANK}/${code}?format=json&date=${FROM}:${TO}&per_page=20000`);
    if (meta.pages !== 1) throw new Error(`${code}: expected one page, got ${meta.pages}`);
    return rows.filter((r) => r.value !== null && r.countryiso3code)
      .map((r) => [r.countryiso3code, Number(r.date), r.value]);
  }]),
];

let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < jobs.length) {
    const [name, load] = jobs[next++];
    const rows = await saveOnce(name, load);
    console.log(`${name}: ${rows.length} rows`);
  }
}));
writeFileSync(new URL("meta.json", CACHE), JSON.stringify({ from: FROM, to: TO, fetched: new Date().toISOString().slice(0, 10) }));
console.log(`Fetched ${FROM} to ${TO}`);

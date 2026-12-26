// Turns the downloads in pipeline/.cache into the files the site and benchmark read.
// Writes to pipeline/.out only. check.mjs copies them into place if every check passes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import worldCountries from "world-countries";

const read = (name) => JSON.parse(readFileSync(new URL(`./.cache/${name}.json`, import.meta.url), "utf8"));
const OUT = new URL("./.out/", import.meta.url);
mkdirSync(OUT, { recursive: true });

const { from, to, fetched } = read("meta");
const years = Array.from({ length: to - from + 1 }, (_, i) => from + i);

// Order matters: a series refers to its measure by position in this list.
const MEASURES = [
  ["refugees", "refugees"],
  ["asylum", "asylum_seekers"],
  ["idps", "idps"],
  ["stateless", "stateless"],
  ["oip", "oip"],
  ["ooc", "ooc"],
  ["returnedRefugees", "returned_refugees"],
  ["returnedIdps", "returned_idps"],
];
const UNRWA = MEASURES.length;
const measureKeys = [...MEASURES.map(([key]) => key), "unrwa"];

const SHORT_NAMES = {
  BOL: "Bolivia", BRN: "Brunei", CAF: "Central African Republic", COD: "DR Congo",
  COG: "Republic of the Congo", CIV: "Côte d’Ivoire", CUW: "Curaçao", DOM: "Dominican Republic", FSM: "Micronesia", GBR: "United Kingdom", HKG: "Hong Kong SAR",
  IRN: "Iran", KOR: "South Korea", LAO: "Laos", MAC: "Macao SAR", MDA: "Moldova", NLD: "Netherlands",
  PRK: "North Korea", PSE: "State of Palestine", RUS: "Russia", SRB: "Serbia and Kosovo",
  SXM: "Sint Maarten", SYR: "Syria", TZA: "Tanzania", USA: "United States", VEN: "Venezuela", VNM: "Vietnam",
  UNK: "Unknown origin", XXA: "Stateless people",
};
// UNHCR reports Serbia and Kosovo together (S/RES/1244), so population and income need care.
const NO_RESIDENT_RATE = new Set(["SRB"]);

const index = new Map();
const countries = [];
const unhcr = new Map(read("countries").map((c) => [c.iso, c]));
const atlas = new Map(worldCountries.map((c) => [c.cca3, c]));
function countryIndex(iso, name) {
  if (!index.has(iso)) {
    // UNHCR uses UNK for "unknown". The atlas uses the same code for Kosovo, so don't look it up.
    const place = iso === "UNK" ? null : atlas.get(iso);
    index.set(iso, countries.length);
    countries.push({
      iso,
      name: SHORT_NAMES[iso] ?? name.trim(),
      region: unhcr.get(iso)?.majorArea ?? null,
      map: place?.ccn3 ?? null,
      at: place ? [place.latlng[1], place.latlng[0]] : null,
    });
  }
  return index.get(iso);
}

const series = new Map(); // "origin|host|measure" -> { year: value }
const put = (origin, host, measure, year, value) => {
  const key = `${origin}|${host}|${measure}`;
  if (!series.has(key)) series.set(key, new Map());
  const byYear = series.get(key);
  if (byYear.has(year)) throw new Error(`Duplicate row: ${key} ${year}`);
  byYear.set(year, value);
};

const csv = [["year", "origin", "host", ...MEASURES.map(([key]) => key), "hostCommunity"].join(",")];
let rowCount = 0;
for (const year of years) {
  for (const row of read(`population-${year}`)) {
    if (Number(row.year) !== year) throw new Error(`population-${year} holds a ${row.year} row`);
    const origin = countryIndex(row.coo_iso, row.coo_name);
    const host = countryIndex(row.coa_iso, row.coa_name);
    MEASURES.forEach(([, field], m) => {
      // "-" means UNHCR did not report the group that year. It is not zero.
      if (row[field] !== "-" && Number(row[field]) !== 0) put(origin, host, m, year, Number(row[field]));
    });
    csv.push([year, row.coo_iso, row.coa_iso, ...[...MEASURES.map(([, f]) => f), "hst"].map((f) => (row[f] === "-" ? "" : row[f]))].join(","));
    rowCount++;
  }
}
const palestine = countryIndex("PSE", "State of Palestine");
for (const row of read("unrwa")) {
  if (Number(row.total)) put(palestine, countryIndex(row.coa_iso, row.coa_name), UNRWA, Number(row.year), Number(row.total));
}

// [origin, host, measure, first year's position, value, value, ...]. Gaps are 0.
const packed = [...series].map(([key, byYear]) => {
  const [origin, host, measure] = key.split("|").map(Number);
  const first = Math.min(...byYear.keys()), last = Math.max(...byYear.keys());
  const values = [];
  for (let y = first; y <= last; y++) values.push(byYear.get(y) ?? 0);
  return [origin, host, measure, first - from, ...values];
}).sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);

const yearly = (name) => {
  const table = {};
  for (const [iso, year, value] of read(name)) {
    if (!index.has(iso) || (name === "residents" && NO_RESIDENT_RATE.has(iso)) || year < from || year > to) continue;
    (table[iso] ??= years.map(() => null))[year - from] = Math.round(value);
  }
  return table;
};

// The first year each group appears in UNHCR's data.
const reportedSince = Object.fromEntries(measureKeys.map((key, m) =>
  [key, from + Math.min(...packed.filter((s) => s[2] === m).map((s) => s[3]))]));

const dataset = { from, to, fetched, measures: measureKeys, reportedSince, countries, series: packed, residents: yearly("residents"), income: yearly("income") };
const json = JSON.stringify(dataset);
const zipped = gzipSync(json, { level: 9 });
const pairs = new Set(packed.map((s) => `${s[0]}|${s[1]}`)).size;
writeFileSync(new URL("refugees.json", OUT), json);
writeFileSync(new URL("population.csv.gz", OUT), gzipSync(csv.join("\n") + "\n", { level: 9 }));

const totals = {};
for (const [, , m, start, ...values] of packed) {
  values.forEach((v, i) => { const y = from + start + i; (totals[y] ??= {})[measureKeys[m]] = (totals[y][measureKeys[m]] ?? 0) + v; });
}
writeFileSync(new URL("manifest.json", OUT), JSON.stringify({ from, to, fetched, rows: rowCount, countries: countries.length, pairs, bytes: json.length, compressedBytes: zipped.length, totals }, null, 2) + "\n");
console.log(`${rowCount} rows, ${pairs} country pairs, ${(json.length / 1024).toFixed(0)} KB (${(zipped.length / 1024).toFixed(0)} KB compressed)`);

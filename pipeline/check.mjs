// Compares the built files with UNHCR's own totals and its published report.
// With --publish, copies them into the site only if every check passes.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const data = json("./.out/refugees.json");
const manifest = json("./.out/manifest.json");
const previousFile = new URL("../data/manifest.json", import.meta.url);
const previous = existsSync(previousFile) ? JSON.parse(readFileSync(previousFile, "utf8")) : null;

const FIELDS = {
  refugees: "refugees", asylum: "asylum_seekers", idps: "idps", stateless: "stateless", oip: "oip",
  ooc: "ooc", returnedRefugees: "returned_refugees", returnedIdps: "returned_idps",
};
// Millions, one decimal, as printed in UNHCR's Global Trends 2025.
// https://www.unhcr.org/sites/default/files/2026-06/global-trends-report-2025.pdf
const PUBLISHED = { year: 2025, millions: { refugees: 28.5, oip: 7.2, asylum: 9.0, unrwa: 6.0 }, combined: 41.6 };
// UNHCR revises old years, but a bigger jump than this needs a person to look at it.
const LARGEST_REVISION = 0.05;

const failures = [];
let passed = 0;
const check = (ok, message) => { if (ok) passed++; else failures.push(message); };

for (const official of json("./.cache/totals.json")) {
  for (const [measure, field] of Object.entries(FIELDS)) {
    const want = official[field] === "-" ? 0 : Number(official[field]);
    const got = manifest.totals[official.year]?.[measure] ?? 0;
    check(got === want, `${official.year} ${measure}: we add up ${got}, UNHCR's server says ${want}`);
  }
}

const published = manifest.totals[PUBLISHED.year];
const round = (n) => Math.round(n / 1e5) / 10;
for (const [measure, want] of Object.entries(PUBLISHED.millions)) {
  check(round(published[measure]) === want, `${PUBLISHED.year} ${measure}: ${round(published[measure])}M, the report says ${want}M`);
}
const combined = round(published.refugees + published.oip + published.unrwa);
check(combined === PUBLISHED.combined, `${PUBLISHED.year} refugees, OIP and UNRWA: ${combined}M, the report says ${PUBLISHED.combined}M`);

for (let y = data.from; y <= data.to; y++) check(manifest.totals[y]?.refugees > 0, `${y} has no refugees`);
check(data.series.every((s) => s.slice(4).every((v) => Number.isInteger(v) && v >= 0)), "A value is negative or not a whole number");
check(data.series.every(([o, h]) => data.countries[o] && data.countries[h]), "A series points at a missing country");
check(new Set(data.countries.map((c) => c.name)).size === data.countries.length, "Two countries share a name");
check(data.countries.every((c) => c.at || ["UNK", "XXA"].includes(c.iso)), "A country has no place on the map");

if (previous) {
  check(manifest.to >= previous.to, `The newest year went back from ${previous.to} to ${manifest.to}`);
  for (const [year, measures] of Object.entries(previous.totals)) {
    for (const key of ["refugees", "asylum", "oip", "unrwa"]) {
      const before = measures[key], now = manifest.totals[year]?.[key] ?? 0;
      if (before) check(Math.abs(now / before - 1) <= LARGEST_REVISION, `${year} ${key} moved from ${before} to ${now}`);
    }
  }
}

if (failures.length) {
  console.error(`${failures.length} checks failed, ${passed} passed. Nothing was published.\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`All ${passed} checks passed.`);
if (process.argv.includes("--publish")) {
  mkdirSync(new URL("../public/data/", import.meta.url), { recursive: true });
  copyFileSync(new URL("./.out/refugees.json", import.meta.url), new URL("../public/data/refugees.json", import.meta.url));
  for (const f of ["population.csv.gz", "manifest.json"]) copyFileSync(new URL(`./.out/${f}`, import.meta.url), new URL(`../data/${f}`, import.meta.url));
  console.log("Published to public/data and data.");
}

// Turns server/data/data.json (113K rows) into the small file the charts use.
// Run from client/: npm run data
import { readFileSync, writeFileSync } from "node:fs";

const rows = JSON.parse(readFileSync(new URL("../../server/data/data.json", import.meta.url), "utf8"));
const TOP = 8;
const years = {};

const add = (map, key, n) => { if (n) map.set(key, (map.get(key) ?? 0) + n); };

for (const r of rows) {
  const y = (years[r.Year] ??= {
    totals: { refugees: 0, asylumSeekers: 0, idps: 0, stateless: 0, returnedRefugees: 0, returnedIdps: 0 },
    hosts: new Map(), origins: new Map(), routes: new Map(), idps: new Map(), asylum: new Map(),
  });
  const host = r["Country of Asylum"], origin = r["Country of Origin"];
  y.totals.refugees += r.Refugees;
  y.totals.asylumSeekers += r["Asylum Seekers"];
  y.totals.idps += r.IDPs;
  y.totals.stateless += r.Stateless;
  y.totals.returnedRefugees += r["Returned Refugees"];
  y.totals.returnedIdps += r["Returned IDPs"];
  add(y.hosts, host, r.Refugees);
  add(y.origins, origin, r.Refugees);
  add(y.routes, `${origin} → ${host}`, r.Refugees);
  add(y.idps, host, r.IDPs);
  add(y.asylum, host, r["Asylum Seekers"]);
}

const top = (map) =>
  [...map].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([name, value]) => ({ name, value }));

const summary = Object.entries(years).map(([year, y]) => ({
  year: Number(year),
  totals: y.totals,
  hosts: top(y.hosts), origins: top(y.origins), routes: top(y.routes),
  idps: top(y.idps), asylum: top(y.asylum),
}));

writeFileSync(new URL("../src/data/summary.json", import.meta.url), JSON.stringify(summary) + "\n");
console.log(`Wrote ${summary.length} years from ${rows.length} rows`);

// Why there is no forecast on the site. Predicts each year from the ones before it and measures the miss.
// Run: npm run forecast
import { readFileSync, writeFileSync } from "node:fs";
import type { RawDataset } from "../shared/data.ts";

const raw: RawDataset = JSON.parse(readFileSync(new URL("../public/data/refugees.json", import.meta.url), "utf8"));
const refugees = raw.measures.indexOf("refugees");
const pairs = raw.series.filter((s) => s[2] === refugees).map(([, , , offset, ...v]) => (year: number) => v[year - raw.from - offset] ?? 0);

const LARGE = 1000, SUDDEN = 5000, HISTORY = 5;
const results = [];
for (let year = 2015; year <= raw.to; year++) {
  let actual = 0, missSame = 0, missTrend = 0, sudden = 0, suddenSeen = 0;
  for (const at of pairs) {
    const before = at(year - 1), now = at(year);
    // Straight line through the last five years.
    const past = Array.from({ length: HISTORY }, (_, i) => at(year - HISTORY + i));
    const mean = past.reduce((a, b) => a + b, 0) / HISTORY, mid = (HISTORY - 1) / 2;
    const slope = past.reduce((sum, v, i) => sum + (i - mid) * (v - mean), 0) / past.reduce((sum, _, i) => sum + (i - mid) ** 2, 0);
    const trend = Math.max(0, mean + slope * (HISTORY - mid));
    if (before >= LARGE) {
      actual += now;
      missSame += Math.abs(now - before);
      missTrend += Math.abs(now - trend);
    }
    if (before < LARGE && now > SUDDEN) { sudden++; if (trend > SUDDEN) suddenSeen++; }
  }
  results.push({ year, sameAsLastYear: +((missSame / actual) * 100).toFixed(1), trendLine: +((missTrend / actual) * 100).toFixed(1), sudden, suddenSeen });
}
writeFileSync(new URL("../public/data/forecast.json", import.meta.url), JSON.stringify(results) + "\n");
console.table(results);

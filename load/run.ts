// Sends the live site a steady stream of requests and times every answer.
//   npm run load            prints the results
//   npm run load -- --save  also writes them for the design page
// It sends on a fixed schedule whether or not earlier requests have come back, so a slow site can't hide by slowing the test down.
import { writeFileSync } from "node:fs";

const SITE = process.env.SITE ?? "https://refugee-routes.pages.dev";
const RATES = [10, 50, 100], SECONDS = 8;
const SCENARIOS = [
  { name: "Open the site", what: "The page itself, sent from Cloudflare's network", send: () => fetch(`${SITE}/`) },
  { name: "Read a saved answer", what: "One lookup in the database", send: () => fetch(`${SITE}/api/answers/4qokssmgae62s2es`) },
  {
    name: "Work out an answer", what: "The server reads the figures and works out the answer from scratch",
    // This answer is already saved, so the test adds nothing to the database.
    send: () => fetch(`${SITE}/api/answers`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "How many Syrians were living in Germany in 2016?", version: 1, query: { intent: "total", from: ["Syria"], living_in: ["Germany"], end_year: 2016 } }),
    }),
  },
];
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const at = (sorted: number[], share: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]);

const results = [];
for (const { name, what, send } of SCENARIOS) {
  // The first requests open connections and wake the server, which every visitor pays for once. They aren't counted.
  await Promise.all(Array.from({ length: 10 }, () => send().then((r) => r.arrayBuffer())));
  for (const rate of RATES) {
    const times: number[] = [], failures: Record<string, number> = {}, waiting: Promise<void>[] = [], start = performance.now();
    for (let i = 0; i < rate * SECONDS; i++) {
      const due = start + (i * 1000) / rate;
      if (due > performance.now()) await pause(due - performance.now());
      waiting.push((async () => {
        let outcome: string;
        try { const res = await send(); await res.arrayBuffer(); outcome = res.ok ? "" : String(res.status); } catch { outcome = "no answer"; }
        // Timed from when it was due, so waiting in line counts.
        times.push(performance.now() - due);
        if (outcome) failures[outcome] = (failures[outcome] ?? 0) + 1;
      })());
    }
    const sent = (performance.now() - start) / 1000;
    await Promise.all(waiting);
    times.sort((a, b) => a - b);
    const failed = Object.values(failures).reduce((a, b) => a + b, 0);
    results.push({ name, what, perSecond: rate, reached: Math.round(times.length / sent), requests: times.length, failed, middle: at(times, 0.5), slow: at(times, 0.95), slowest: at(times, 0.99) });
    console.log(name.padEnd(20), `${rate}/s`.padEnd(6), `middle ${at(times, 0.5)} ms, 95% under ${at(times, 0.95)} ms, 99% under ${at(times, 0.99)} ms, failed ${failed} of ${times.length}`, Object.keys(failures).length ? failures : "");
  }
}
if (process.argv.includes("--save")) writeFileSync(new URL("../public/data/load.json", import.meta.url), `${JSON.stringify({ measured: new Date().toISOString().slice(0, 10), site: SITE, seconds: SECONDS, results }, null, 1)}\n`);

// Runs a full copy of the site for the browser test: pages, server, database and scheduled job. Nothing here touches the live site.
// The copy goes in its own folder, so the test never shares a database with local development.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { versionSql } from "../pipeline/database.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), dir = process.env.E2E_DIR;
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
for (const item of ["dist", "functions", "server", "shared", "data", "jobs", "migrations", "package.json", "tsconfig.json"]) cpSync(join(root, item), join(dir, item), { recursive: true });
symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
// Workers AI needs a Cloudflare account, so the fixed rules read the questions here.
writeFileSync(join(dir, "wrangler.toml"), readFileSync(join(root, "wrangler.toml"), "utf8").replace(/\[ai\]\n.*\n/, ""));

const raw = JSON.parse(readFileSync(join(root, "public/data/refugees.json"), "utf8")), [first] = JSON.parse(readFileSync(join(root, "public/data/versions/index.json"), "utf8")).slice(-1);
writeFileSync(join(dir, "version-1.sql"), versionSql(raw, { ...first, id: 1 }, null).sql);
// A made-up revision for the test to publish: 1,000 more Syrians in Germany in 2016.
const next = structuredClone(raw), pair = next.series.find(([from, host, group]) => raw.countries[from].iso === "SYR" && raw.countries[host].iso === "DEU" && group === 0);
pair[4 + 2016 - raw.from - pair[3]] += 1000;
writeFileSync(join(dir, "version-2.sql"), versionSql(next, { id: 2, downloaded: "2027-07-03", hash: "made-up" }, raw).sql);

const env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" };
const run = (...args) => execFileSync(process.execPath, [wrangler, ...args], { cwd: dir, env, stdio: ["ignore", "ignore", "inherit"] });
mkdirSync(join(dir, ".wrangler"), { recursive: true });
run("d1", "migrations", "apply", "refugee-routes", "--local");
run("d1", "execute", "refugee-routes", "--local", "--yes", "--file", "version-1.sql");

const start = (...args) => spawn(process.execPath, [wrangler, ...args], { cwd: dir, env, stdio: ["ignore", "inherit", "inherit"] });
const servers = [
  start("dev", "-c", "jobs/wrangler.toml", "--test-scheduled", "--persist-to", ".wrangler/state", "--port", process.env.E2E_JOB_PORT),
  start("pages", "dev", "--port", process.env.E2E_PORT),
];
const stop = () => { for (const s of servers) s.kill("SIGTERM"); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);

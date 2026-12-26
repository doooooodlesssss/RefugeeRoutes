// Adds any saved versions the database doesn't have yet. Safe to run again.
//   npm run db:load              the copy on this computer
//   npm run db:load -- --remote  the live database. Run it before publishing the site.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { versionSql } from "./database.mjs";
import { readIndex, readVersion } from "./versions.mjs";

const where = process.argv.includes("--remote") ? "--remote" : "--local";
const wrangler = (...args) => execFileSync("npx", ["wrangler", "d1", ...args, where], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, CI: "1" } });
const query = (sql) => JSON.parse(wrangler("execute", "refugee-routes", "--json", "--command", sql))[0].results;

wrangler("migrations", "apply", "refugee-routes");
const versions = new URL("../public/data/versions/", import.meta.url), out = new URL("./.out/", import.meta.url);
mkdirSync(out, { recursive: true });
const loaded = new Map(query("SELECT id, hash FROM versions").map((v) => [v.id, v.hash]));
for (const entry of readIndex(versions)) {
  if (loaded.has(entry.id)) {
    if (loaded.get(entry.id) !== entry.hash) throw new Error(`Version ${entry.id} in the database isn't the version ${entry.id} saved here.`);
    continue;
  }
  const { sql, rows, inserted } = versionSql(readVersion(versions, entry.id), entry, entry.id > 1 ? readVersion(versions, entry.id - 1) : null);
  const file = fileURLToPath(new URL(`version-${entry.id}.sql`, out));
  writeFileSync(file, sql);
  wrangler("execute", "refugee-routes", "--yes", "--file", file);
  const [{ n }] = query(`SELECT count(*) AS n FROM series WHERE from_version <= ${entry.id} AND (to_version IS NULL OR to_version > ${entry.id})`);
  if (n !== rows) throw new Error(`Version ${entry.id} should have ${rows} rows, but the database has ${n}.`);
  console.log(`Loaded version ${entry.id}: ${inserted} rows written, ${rows} in use.`);
}
console.log(`The ${where.slice(2)} database is up to date.`);

// Exits 0 if the figures differ from the last commit, 1 if only the download date does.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const figures = (text) => JSON.stringify({ ...JSON.parse(text), fetched: null, bytes: null, compressedBytes: null });
const before = execFileSync("git", ["show", "HEAD:data/manifest.json"], { encoding: "utf8" });
const changed = figures(before) !== figures(readFileSync(new URL("../data/manifest.json", import.meta.url), "utf8"));
console.log(changed ? "The figures changed." : "No change.");
process.exit(changed ? 0 : 1);

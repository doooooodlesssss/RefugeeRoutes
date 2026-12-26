// Runs the real check-and-publish script on made-up revisions, in a temporary folder.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compare, figuresOf, fingerprint, readIndex, readVersion } from "../pipeline/versions.mjs";

const repo = new URL("../", import.meta.url);
const real = readFileSync(new URL("public/data/refugees.json", repo), "utf8");
const FIELDS = { refugees: "refugees", asylum: "asylum_seekers", idps: "idps", stateless: "stateless", oip: "oip", ooc: "ooc", returnedRefugees: "returned_refugees", returnedIdps: "returned_idps" };

let root;
const at = (path) => join(root, path);
const versions = () => pathToFileURL(at("public/data/versions/"));
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "versions-"));
  for (const f of ["check.mjs", "versions.mjs"]) cpSync(new URL(`pipeline/${f}`, repo), at(`pipeline/${f}`));
  cpSync(new URL("public/data/refugees.json", repo), at("public/data/refugees.json"));
  cpSync(new URL("public/data/versions/", repo), at("public/data/versions"), { recursive: true });
  cpSync(new URL("data/", repo), at("data"), { recursive: true });
  for (const f of [".out", ".cache"]) mkdirSync(at(`pipeline/${f}`), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Stands in for a download and build where UNHCR has changed some figures. `lie` makes UNHCR's own total disagree. */
function update(change, lie = 0) {
  const data = JSON.parse(real);
  change(data);
  const totals = {};
  for (const [, , m, start, ...values] of data.series) values.forEach((v, i) => {
    const y = data.from + start + i;
    (totals[y] ??= {})[data.measures[m]] = (totals[y][data.measures[m]] ?? 0) + v;
  });
  const official = Object.entries(totals).map(([year, t]) => ({ year, ...Object.fromEntries(Object.entries(FIELDS).map(([key, field]) => [field, t[key] ?? 0])) }));
  official[0].refugees += lie;
  writeFileSync(at("pipeline/.out/refugees.json"), JSON.stringify(data));
  writeFileSync(at("pipeline/.out/manifest.json"), JSON.stringify({ from: data.from, to: data.to, totals }));
  writeFileSync(at("pipeline/.out/population.csv.gz"), "");
  writeFileSync(at("pipeline/.cache/totals.json"), JSON.stringify(official));
  return spawnSync(process.execPath, [at("pipeline/check.mjs"), "--publish"], { encoding: "utf8" });
}
/** Changes one figure, and returns what it was. */
function set(data, group, origin, host, year, value) {
  const iso = (i) => data.countries[i].iso;
  const s = data.series.find((x) => data.measures[x[2]] === group && iso(x[0]) === origin && iso(x[1]) === host);
  const i = 4 + year - data.from - s[3];
  const was = s[i];
  s[i] = value(was);
  return was;
}
const everything = () => Object.fromEntries(["public", "data"].flatMap((d) => readdirSync(at(d), { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile()).map((e) => { const path = join(e.parentPath, e.name); return [path, readFileSync(path).toString("base64")]; }));
const latest = () => readIndex(versions()).at(-1);

describe("a revision by UNHCR", () => {
  it("saves a new version and lists exactly the figures that changed", () => {
    const first = latest(), saved = readFileSync(at(`public/data/versions/${first.id}.json.gz`));
    let germany, colombia;
    const run = update((d) => {
      germany = set(d, "refugees", "SYR", "DEU", 2016, (n) => n + 1000);
      colombia = set(d, "oip", "VEN", "COL", 2025, (n) => n - 2500);
    });
    expect(run.stderr + run.stdout).toContain(`Published version ${first.id + 1}`);
    expect(JSON.parse(readFileSync(at(`public/data/versions/${first.id + 1}.changes.json`), "utf8"))).toEqual([
      { year: 2025, group: "oip", origin: "VEN", host: "COL", before: colombia, after: colombia - 2500 },
      { year: 2016, group: "refugees", origin: "SYR", host: "DEU", before: germany, after: germany + 1000 },
    ]);
    expect(latest().summary).toEqual({ revised: 2, added: 0, removed: 0, context: 0, newYears: [], newFigures: 0 });
    expect(JSON.parse(readFileSync(at("public/data/refugees.json"), "utf8")).version).toBe(first.id + 1);
    // The old version is still there, untouched.
    expect(readFileSync(at(`public/data/versions/${first.id}.json.gz`)).equals(saved)).toBe(true);
  });
  it("catches a change in the newest year's total, even though the printed report can't match any more", () => {
    const run = update((d) => set(d, "refugees", "UKR", "DEU", 2025, (n) => n + 200_000));
    expect(run.stdout).toContain("Published version");
  });
  it("tells figures that appeared or disappeared from ones that were revised", () => {
    update((d) => { set(d, "refugees", "SYR", "DEU", 2016, () => 0); d.residents.LBN[25] += 7; });
    expect(latest().summary).toMatchObject({ revised: 0, removed: 1, context: 1 });
    update((d) => { d.residents.LBN[25] += 7; });
    expect(latest().summary).toMatchObject({ revised: 0, added: 1, removed: 0, context: 0 });
  });
  it("doesn't call a new year's figures revisions", () => {
    const before = JSON.parse(real), after = structuredClone(before);
    after.to++;
    const long = after.series.find((s) => s[3] + s.length - 4 === before.to - before.from + 1);
    long.push(123);
    expect(compare(before, after)).toEqual({ changes: [], summary: { revised: 0, added: 0, removed: 0, context: 0, newYears: [after.to], newFigures: 1 } });
  });
});

describe("when there is nothing safe to save", () => {
  it("saves no version if only the download date or the order moved", () => {
    const { id } = latest();
    const run = update((d) => { d.fetched = "2027-01-03"; d.series.reverse(); });
    expect(run.stdout).toContain(`Still version ${id}`);
    expect(latest().id).toBe(id);
  });
  it("changes nothing if a check fails", () => {
    const before = everything();
    const off = update((d) => set(d, "refugees", "SYR", "DEU", 2016, (n) => n + 1000), 1);
    expect(off.status).toBe(1);
    const jump = update((d) => set(d, "refugees", "SYR", "DEU", 2016, (n) => n + 5_000_000));
    expect(jump.status).toBe(1);
    expect(everything()).toEqual(before);
  });
  it("recovers from a run that died before it finished", () => {
    const { id } = latest();
    writeFileSync(at(`public/data/versions/${id + 1}.json.gz`), "half a file");
    writeFileSync(at(`public/data/versions/${id + 1}.changes.json`), "[");
    update((d) => set(d, "refugees", "SYR", "DEU", 2016, (n) => n + 1000));
    expect(readIndex(versions()).map((v) => v.id)).toEqual([...readIndex(new URL("public/data/versions/", repo)).map((v) => v.id), id + 1]);
    expect(fingerprint(figuresOf(readVersion(versions(), id + 1)))).toBe(latest().hash);
  });
  it("stops if a saved version was altered", () => {
    const { id } = latest();
    writeFileSync(at(`public/data/versions/${id}.json.gz`), readFileSync(at(`public/data/versions/${id}.json.gz`)).subarray(0, 1000));
    expect(update((d) => set(d, "refugees", "SYR", "DEU", 2016, (n) => n + 1000)).status).not.toBe(0);
    expect(latest().id).toBe(id);
  });
});

describe("the versions saved in this repo", () => {
  const folder = new URL("public/data/versions/", repo);
  it("all match their fingerprints, and each change list matches the two versions it compares", () => {
    const index = readIndex(folder);
    index.forEach((v, i) => {
      expect(v.id).toBe(i + 1);
      const saved = readVersion(folder, v.id);
      expect(fingerprint(figuresOf(saved)), `version ${v.id}`).toBe(v.hash);
      if (i > 0) expect(JSON.parse(readFileSync(new URL(`${v.id}.changes.json`, folder), "utf8"))).toEqual(compare(readVersion(folder, v.id - 1), saved).changes);
    });
  });
  it("end with the figures the site is showing", () => {
    const live = JSON.parse(real), newest = readIndex(folder).at(-1);
    expect(live.version).toBe(newest.id);
    expect(fingerprint(figuresOf(live))).toBe(newest.hash);
  });
});

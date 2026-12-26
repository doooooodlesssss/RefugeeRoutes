// Keeps every published version of the figures, and lists exactly what changed between them.
// A version is saved once and never edited. Saved answers can point at its number.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

/** Every figure an answer can use, as "group|from|living in|year" -> number. Zeros and blanks are left out, because answers treat them the same. */
export function figuresOf(dataset) {
  const figures = new Map();
  const iso = (i) => dataset.countries[i].iso;
  for (const [origin, host, measure, start, ...values] of dataset.series) {
    values.forEach((v, i) => { if (v) figures.set([dataset.measures[measure], iso(origin), iso(host), dataset.from + start + i].join("|"), v); });
  }
  // Rates are worked out from these, so a change here changes an answer too.
  for (const group of ["residents", "income"]) {
    for (const [country, values] of Object.entries(dataset[group])) {
      values.forEach((v, i) => { if (v) figures.set([group, "", country, dataset.from + i].join("|"), v); });
    }
  }
  return figures;
}

/** The same figures always give the same fingerprint, whatever order they arrive in or day they were downloaded. */
export function fingerprint(figures) {
  const lines = [...figures].map(([key, value]) => `${key}=${value}`).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

const isContext = (group) => group === "residents" || group === "income";

/** Differences for years both versions cover. A year that's new is counted apart, because nothing was revised. */
export function compare(before, after) {
  const old = figuresOf(before), now = figuresOf(after);
  const changes = [], newYears = new Set();
  let newFigures = 0;
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    const was = old.get(key) ?? 0, is = now.get(key) ?? 0;
    if (was === is) continue;
    const [group, origin, host, y] = key.split("|");
    const year = Number(y);
    if (year < before.from || year > before.to) { newYears.add(year); newFigures++; continue; }
    changes.push({ year, group, origin: origin || null, host, before: was, after: is });
  }
  const size = (c) => Math.abs(c.after - c.before);
  const name = (c) => `${c.group}|${c.origin}|${c.host}|${c.year}`;
  changes.sort((a, b) => isContext(a.group) - isContext(b.group) || size(b) - size(a) || (name(a) < name(b) ? -1 : 1));
  const people = changes.filter((c) => !isContext(c.group));
  return {
    changes,
    summary: {
      revised: people.filter((c) => c.before && c.after).length,
      added: people.filter((c) => !c.before).length,
      removed: people.filter((c) => !c.after).length,
      context: changes.length - people.length,
      newYears: [...newYears].sort(), newFigures,
    },
  };
}

function write(file, content) {
  const partial = new URL(`${file.href}.part`);
  writeFileSync(partial, content);
  renameSync(partial, file);
}

export const readIndex = (folder) => {
  const file = new URL("index.json", folder);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
};
export const readVersion = (folder, id) => JSON.parse(gunzipSync(readFileSync(new URL(`${id}.json.gz`, folder))));

/**
 * Saves the dataset as a new version if any figure differs from the newest one.
 * The index is written last, so a run that dies halfway leaves no half-saved version: the next run starts it again.
 * `place` puts the live files in position, and runs before the index is written.
 */
export function saveVersion(folder, dataset, place) {
  mkdirSync(folder, { recursive: true });
  const index = readIndex(folder);
  const latest = index.at(-1);
  const figures = figuresOf(dataset);
  const hash = fingerprint(figures);
  if (latest?.hash === hash) {
    place({ ...dataset, version: latest.id });
    return { id: latest.id, isNew: false };
  }
  const id = (latest?.id ?? 0) + 1;
  const versioned = { ...dataset, version: id };
  let summary = null;
  if (latest) {
    const previous = readVersion(folder, latest.id);
    if (fingerprint(figuresOf(previous)) !== latest.hash) throw new Error(`Saved version ${latest.id} doesn't match its fingerprint. Restore it from Git before updating.`);
    const result = compare(previous, versioned);
    summary = result.summary;
    write(new URL(`${id}.changes.json`, folder), `[\n${result.changes.map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);
  }
  write(new URL(`${id}.json.gz`, folder), gzipSync(JSON.stringify(versioned), { level: 9 }));
  place(versioned);
  write(new URL("index.json", folder), JSON.stringify([...index, { id, downloaded: dataset.fetched, from: dataset.from, to: dataset.to, figures: figures.size, hash, summary }], null, 2) + "\n");
  return { id, isNew: true, summary };
}

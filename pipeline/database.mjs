// Turns saved versions into SQL for the database behind saved answers.
const EVERY = "*";

/** Every row the database needs for one version, keyed by group, origin and host. */
export function seriesOf(dataset) {
  const rows = new Map(), length = dataset.to - dataset.from + 1;
  const add = (grp, origin, host, start, values) => {
    const key = `${grp}|${origin}|${host}`;
    if (!rows.has(key)) rows.set(key, new Array(length).fill(0));
    const row = rows.get(key);
    values.forEach((v, i) => { row[start + i] += v ?? 0; });
  };
  for (const [o, h, m, start, ...values] of dataset.series) {
    const grp = dataset.measures[m], origin = dataset.countries[o].iso, host = dataset.countries[h].iso;
    for (const from of [origin, EVERY]) for (const to of [host, EVERY]) add(grp, from, to, start, values);
  }
  for (const grp of ["residents", "income"]) for (const [iso, values] of Object.entries(dataset[grp])) add(grp, "", iso, 0, values);

  return new Map([...rows].map(([key, values]) => {
    const first = values.findIndex(Boolean), last = values.findLastIndex(Boolean);
    return [key, first < 0 ? null : { firstYear: dataset.from + first, vals: JSON.stringify(values.slice(first, last + 1)) }];
  }).filter(([, row]) => row));
}

const text = (s) => `'${String(s).replaceAll("'", "''")}'`;
const MAX_STATEMENT = 90_000; // D1 allows 100 KB.

/**
 * SQL that adds one version. Only rows that differ from the version before are written.
 * Running it twice is safe, and the version row comes last, so a half-loaded version is never used.
 */
export function versionSql(dataset, entry, before) {
  const now = seriesOf(dataset), old = before ? seriesOf(before) : new Map();
  const same = (a, b) => a && b && a.firstYear === b.firstYear && a.vals === b.vals;
  const sql = [];
  for (const [key, row] of old) {
    if (same(row, now.get(key))) continue;
    const [grp, origin, host] = key.split("|");
    sql.push(`UPDATE series SET to_version = ${entry.id} WHERE grp = ${text(grp)} AND origin = ${text(origin)} AND host = ${text(host)} AND to_version IS NULL AND from_version < ${entry.id};`);
  }
  const INSERT = "INSERT OR REPLACE INTO series (grp, origin, host, from_version, to_version, first_year, vals) VALUES\n";
  let batch = [], size = 0, inserted = 0;
  const flush = () => { if (batch.length) sql.push(`${INSERT}${batch.join(",\n")};`); batch = []; size = 0; };
  for (const [key, row] of now) {
    if (same(row, old.get(key))) continue;
    const [grp, origin, host] = key.split("|");
    const line = `(${text(grp)},${text(origin)},${text(host)},${entry.id},NULL,${row.firstYear},${text(row.vals)})`;
    if (size + line.length > MAX_STATEMENT) flush();
    batch.push(line); size += line.length + 2; inserted++;
  }
  flush();
  const { from, to, reportedSince, countries } = dataset;
  const meta = { from, to, reportedSince, countries: countries.map(({ iso, name }) => ({ iso, name })) };
  sql.push(`INSERT OR REPLACE INTO versions (id, downloaded, hash, meta) VALUES (${entry.id}, ${text(entry.downloaded)}, ${text(entry.hash)}, ${text(JSON.stringify(meta))});`);
  return { sql: sql.join("\n") + "\n", rows: now.size, inserted };
}

-- Public statistics only. Nothing here is about a person: no refugee records, no visitor's name, address or IP.

-- One row for each published version of the figures.
CREATE TABLE versions (
  id INTEGER PRIMARY KEY,
  downloaded TEXT NOT NULL,
  hash TEXT NOT NULL,
  -- Years covered, country names and when each group was first reported, as JSON.
  meta TEXT NOT NULL
);

-- One row for each group and pair of countries, with a value for every year from first_year on.
-- '*' stands for every country, so a total is one row instead of thousands.
-- A row is good from from_version until just before to_version. A new version only writes the rows it changes.
CREATE TABLE series (
  grp TEXT NOT NULL,
  origin TEXT NOT NULL,
  host TEXT NOT NULL,
  from_version INTEGER NOT NULL,
  to_version INTEGER,
  first_year INTEGER NOT NULL,
  vals TEXT NOT NULL,
  PRIMARY KEY (grp, origin, host, from_version)
) WITHOUT ROWID;
-- The primary key finds rows by origin. This finds them by host.
CREATE INDEX series_by_host ON series (grp, host);

-- Saved once and never changed. The id is worked out from the version, question and query.
CREATE TABLE answers (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  query TEXT NOT NULL,
  sentence TEXT NOT NULL,
  figure REAL NOT NULL,
  unit TEXT NOT NULL,
  details TEXT NOT NULL,
  source TEXT NOT NULL,
  version INTEGER NOT NULL REFERENCES versions (id),
  created_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX answers_by_day ON answers (created_at);

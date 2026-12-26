-- Limits for each visitor, and a record of what went wrong. Neither says who anyone is.

-- A random key for each day. IP addresses are scrambled with it and never stored. Deleting the key makes yesterday's counts untraceable.
CREATE TABLE day_keys (day TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

CREATE TABLE limits (
  visitor TEXT NOT NULL,
  what TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (visitor, what, ends_at)
) WITHOUT ROWID;
CREATE INDEX limits_by_end ON limits (ends_at);

-- One row for each kind of error, not each time it happens.
CREATE TABLE errors (
  id TEXT PRIMARY KEY,
  place TEXT NOT NULL,
  what TEXT NOT NULL,
  -- Counted once a minute at most, so a flood of errors can't use up the database.
  minutes INTEGER NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
) WITHOUT ROWID;

-- When each scheduled job last finished.
CREATE TABLE job_runs (job TEXT PRIMARY KEY, finished_at TEXT NOT NULL) WITHOUT ROWID;

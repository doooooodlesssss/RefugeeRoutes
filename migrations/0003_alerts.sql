-- Finds saved figures that a new version changes, and tells each person once. No new details about anyone are stored.

-- The last version a report was checked against, and everyone told.
ALTER TABLE reports ADD COLUMN checked INTEGER NOT NULL DEFAULT 0;
CREATE INDEX reports_by_checked ON reports (checked);

-- One answer worked out on two versions. attempts goes up before the work starts, so a check that crashes still counts.
CREATE TABLE checks (
  answer TEXT NOT NULL REFERENCES answers (id),
  base INTEGER NOT NULL,
  version INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  -- Empty until the check finishes.
  changed INTEGER,
  -- What a report prints on each version, as JSON: the sentence, then its notes.
  before TEXT,
  after TEXT,
  PRIMARY KEY (answer, base, version)
) WITHOUT ROWID;

-- A change people were told about. The next check of this answer in this report starts from here.
CREATE TABLE revisions (
  report TEXT NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  answer TEXT NOT NULL REFERENCES answers (id),
  version INTEGER NOT NULL,
  before TEXT NOT NULL,
  after TEXT NOT NULL,
  PRIMARY KEY (report, answer, version)
) WITHOUT ROWID;

-- The key allows one alert for each person, report and version, whatever the job does.
CREATE TABLE alerts (
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  report TEXT NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT,
  PRIMARY KEY (account, report, version)
) WITHOUT ROWID;
CREATE INDEX alerts_by_report ON alerts (report);

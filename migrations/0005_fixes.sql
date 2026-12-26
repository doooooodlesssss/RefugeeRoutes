-- A report can change more than once on the same version, when an outdated answer is added later. Each time is a new round.
-- A person's alert is unread while the last round they were told about is ahead of the last one they read. read_at is no longer used.
ALTER TABLE revisions ADD COLUMN round INTEGER NOT NULL DEFAULT 1;
ALTER TABLE alerts ADD COLUMN told INTEGER NOT NULL DEFAULT 1;
ALTER TABLE alerts ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;
UPDATE alerts SET seen = 1 WHERE read_at IS NOT NULL;

-- The site signs what it hands out with these, so it can recognise it later without storing it.
CREATE TABLE site_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

-- Sign-in challenges are signed instead of stored, so unfinished ones take no room. Only used ones are kept, until they expire.
-- The challenges table is no longer used.
CREATE TABLE used_challenges (id TEXT PRIMARY KEY, expires_at TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX used_challenges_by_end ON used_challenges (expires_at);

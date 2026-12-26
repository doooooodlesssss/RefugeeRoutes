-- Accounts hold a name the person picks and nothing else about them: no email, password, phone number or IP address.
-- Reports hold a title and saved answers. There is no free text, so details about a refugee have nowhere to go.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- A fingerprint of the recovery code. The code itself is shown once and never stored.
  recovery TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX accounts_by_day ON accounts (created_at);

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  created_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX passkeys_by_account ON passkeys (account);

-- One row for each sign-in that has started and not finished. Used once, within five minutes.
CREATE TABLE challenges (
  challenge TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('new', 'signin', 'add', 'recover', 'confirm')),
  account TEXT,
  name TEXT,
  recovery TEXT,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX challenges_by_expiry ON challenges (expires_at);

-- The browser holds the session's token. This holds only its fingerprint.
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  confirmed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_by_account ON sessions (account);

CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE members (
  team TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  PRIMARY KEY (team, account)
) WITHOUT ROWID;
CREATE INDEX members_by_account ON members (account);

-- An invitation link works once. This holds only its fingerprint.
CREATE TABLE invites (
  token TEXT PRIMARY KEY,
  team TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX invites_by_team ON invites (team);

-- A report belongs to one person or one team, never both. share is the secret part of its public link, if it has one.
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  owner TEXT REFERENCES accounts (id) ON DELETE CASCADE,
  team TEXT REFERENCES teams (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  share TEXT UNIQUE,
  -- Changes with every edit, so two people can't overwrite each other without noticing.
  stamp TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((owner IS NULL) <> (team IS NULL))
);
CREATE INDEX reports_by_owner ON reports (owner);
CREATE INDEX reports_by_team ON reports (team);

CREATE TABLE report_answers (
  report TEXT NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  answer TEXT NOT NULL REFERENCES answers (id),
  PRIMARY KEY (report, position)
) WITHOUT ROWID;
-- Finds every report that uses an answer.
CREATE INDEX report_answers_by_answer ON report_answers (answer);

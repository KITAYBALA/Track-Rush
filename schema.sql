CREATE TABLE IF NOT EXISTS ranked_players (
  id TEXT PRIMARY KEY, credential TEXT NOT NULL UNIQUE, name TEXT NOT NULL, rank TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
  current_match TEXT, last_track TEXT
);
CREATE TABLE IF NOT EXISTS ranked_queue (
  pid TEXT PRIMARY KEY REFERENCES ranked_players(id), joined INTEGER NOT NULL, seen INTEGER NOT NULL, look TEXT
);
CREATE INDEX IF NOT EXISTS ranked_queue_seen ON ranked_queue(seen);
CREATE TABLE IF NOT EXISTS ranked_matches (
  id TEXT PRIMARY KEY, a TEXT NOT NULL REFERENCES ranked_players(id), b TEXT NOT NULL REFERENCES ranked_players(id),
  course TEXT NOT NULL, start INTEGER NOT NULL, deadline INTEGER NOT NULL, settled INTEGER,
  decisive INTEGER NOT NULL DEFAULT 0, CHECK(a < b)
);
CREATE INDEX IF NOT EXISTS ranked_matches_pair ON ranked_matches(a,b,settled);
CREATE TABLE IF NOT EXISTS ranked_entries (
  mid TEXT NOT NULL REFERENCES ranked_matches(id), pid TEXT NOT NULL REFERENCES ranked_players(id), attempt TEXT NOT NULL,
  label TEXT NOT NULL, status TEXT NOT NULL, steps INTEGER NOT NULL DEFAULT 0, finish INTEGER, seen INTEGER NOT NULL,
  checkpoints INTEGER NOT NULL DEFAULT 0, pose TEXT, simulation TEXT, result TEXT,
  PRIMARY KEY(mid,pid)
);
CREATE TABLE IF NOT EXISTS ranked_inputs (
  mid TEXT NOT NULL, pid TEXT NOT NULL, first INTEGER NOT NULL, inputs TEXT NOT NULL,
  PRIMARY KEY(mid,pid,first), FOREIGN KEY(mid,pid) REFERENCES ranked_entries(mid,pid)
);
-- A failed precondition aborts the entire D1 batch. Successful checks insert no rows.
CREATE TABLE IF NOT EXISTS ranked_guard (ok INTEGER NOT NULL CONSTRAINT ranked_conflict CHECK(ok = 1));
CREATE TABLE IF NOT EXISTS ranked_rates (subject TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS studio_owner (
  slot INTEGER PRIMARY KEY CHECK(slot=1), pid TEXT NOT NULL UNIQUE REFERENCES ranked_players(id), claimed INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_testers (
  pid TEXT PRIMARY KEY REFERENCES ranked_players(id), granted_by TEXT NOT NULL REFERENCES ranked_players(id), granted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_invites (
  id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, issuer TEXT NOT NULL REFERENCES ranked_players(id),
  expires INTEGER NOT NULL, revoked INTEGER, used_by TEXT REFERENCES ranked_players(id), used INTEGER
);
CREATE TABLE IF NOT EXISTS studio_tracks (
  id TEXT PRIMARY KEY, owner_id TEXT REFERENCES ranked_players(id), legacy_uid TEXT,
  author_name TEXT NOT NULL, name TEXT NOT NULL, world TEXT NOT NULL, code TEXT NOT NULL,
  medals TEXT, author TEXT, ghost TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS studio_track_layout ON studio_tracks(owner_id,world,code);
CREATE INDEX IF NOT EXISTS studio_track_order ON studio_tracks(updated,id);
CREATE TABLE IF NOT EXISTS studio_seed (
  id TEXT PRIMARY KEY, nonce TEXT NOT NULL
);

-- Live Knockout and shared racing names
CREATE TABLE IF NOT EXISTS play_racing_names (
  owner TEXT PRIMARY KEY,
  name_key TEXT UNIQUE,
  name TEXT NOT NULL,
  revision INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS live_ko_matches (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  start INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  decision TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS live_ko_match_age ON live_ko_matches(start);
CREATE TABLE IF NOT EXISTS live_ko_seats (
  racer TEXT PRIMARY KEY,
  ticket TEXT NOT NULL UNIQUE,
  joined INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  label TEXT NOT NULL,
  car TEXT NOT NULL,
  mid TEXT REFERENCES live_ko_matches(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS live_ko_queue ON live_ko_seats(mid,joined);
CREATE TABLE IF NOT EXISTS live_ko_drivers (
  mid TEXT NOT NULL REFERENCES live_ko_matches(id) ON DELETE CASCADE,
  racer TEXT NOT NULL,
  sid TEXT NOT NULL,
  label TEXT NOT NULL,
  car TEXT NOT NULL,
  seen INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  steps INTEGER NOT NULL DEFAULT 0,
  gates TEXT NOT NULL DEFAULT '[]',
  splits TEXT NOT NULL DEFAULT '[]',
  pose TEXT,
  finish INTEGER,
  departed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(mid,racer),
  UNIQUE(mid,sid)
);

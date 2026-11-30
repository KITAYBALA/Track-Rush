CREATE TABLE IF NOT EXISTS studio_owner (
  slot INTEGER PRIMARY KEY CHECK(slot=1), pid TEXT NOT NULL UNIQUE REFERENCES ranked_players(id), claimed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS studio_testers (
  pid TEXT PRIMARY KEY REFERENCES ranked_players(id), granted_by TEXT NOT NULL REFERENCES ranked_players(id), granted INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS studio_invites (
  id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, issuer TEXT NOT NULL REFERENCES ranked_players(id),
  expires INTEGER NOT NULL, revoked INTEGER, used_by TEXT REFERENCES ranked_players(id), used INTEGER
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS studio_tracks (
  id TEXT PRIMARY KEY, owner_id TEXT REFERENCES ranked_players(id), legacy_uid TEXT,
  author_name TEXT NOT NULL, name TEXT NOT NULL, world TEXT NOT NULL, code TEXT NOT NULL,
  medals TEXT, author TEXT, ghost TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS studio_track_layout ON studio_tracks(owner_id,world,code);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS studio_track_order ON studio_tracks(updated,id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS studio_seed (
  id TEXT PRIMARY KEY, nonce TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ranked_players (
  id TEXT PRIMARY KEY, credential TEXT NOT NULL UNIQUE, name TEXT NOT NULL, rank TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
  current_match TEXT, last_track TEXT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ranked_queue (
  pid TEXT PRIMARY KEY REFERENCES ranked_players(id), joined INTEGER NOT NULL, seen INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ranked_queue_seen ON ranked_queue(seen);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ranked_matches (
  id TEXT PRIMARY KEY, a TEXT NOT NULL REFERENCES ranked_players(id), b TEXT NOT NULL REFERENCES ranked_players(id),
  course TEXT NOT NULL, start INTEGER NOT NULL, deadline INTEGER NOT NULL, settled INTEGER,
  decisive INTEGER NOT NULL DEFAULT 0, CHECK(a < b)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ranked_matches_pair ON ranked_matches(a,b,settled);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ranked_entries (
  mid TEXT NOT NULL REFERENCES ranked_matches(id), pid TEXT NOT NULL REFERENCES ranked_players(id), attempt TEXT NOT NULL,
  label TEXT NOT NULL, status TEXT NOT NULL, steps INTEGER NOT NULL DEFAULT 0, finish INTEGER, seen INTEGER NOT NULL,
  checkpoints INTEGER NOT NULL DEFAULT 0, pose TEXT, simulation TEXT, result TEXT,
  PRIMARY KEY(mid,pid)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ranked_inputs (
  mid TEXT NOT NULL, pid TEXT NOT NULL, first INTEGER NOT NULL, inputs TEXT NOT NULL,
  PRIMARY KEY(mid,pid,first), FOREIGN KEY(mid,pid) REFERENCES ranked_entries(mid,pid)
);
--> statement-breakpoint
-- A failed precondition aborts the entire D1 batch. Successful checks insert no rows.
CREATE TABLE IF NOT EXISTS ranked_guard (ok INTEGER NOT NULL CONSTRAINT ranked_conflict CHECK(ok = 1));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ranked_rates (subject TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL);

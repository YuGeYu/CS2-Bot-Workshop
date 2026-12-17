CREATE TABLE app_releases (
  version_key TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  quark_url TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL CHECK(source IN ('owner','agent')),
  actor TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  paused_at INTEGER,
  paused_by TEXT
) WITHOUT ROWID;

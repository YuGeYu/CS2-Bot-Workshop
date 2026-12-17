-- Keep the former table as a recovery snapshot. No installers or links are rewritten.
ALTER TABLE app_releases RENAME TO app_releases_before_channels;
CREATE TABLE app_releases (
  product TEXT NOT NULL DEFAULT 'legacy' CHECK(product IN ('legacy','cs2-bot-workshop')),
  version_key TEXT NOT NULL, version TEXT NOT NULL,
  quark_url TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '', source TEXT NOT NULL CHECK(source IN ('owner','agent')),
  actor TEXT NOT NULL, published_at INTEGER NOT NULL, paused_at INTEGER, paused_by TEXT,
  PRIMARY KEY(product,version_key), UNIQUE(product,version)
) WITHOUT ROWID;
INSERT INTO app_releases(product,version_key,version,quark_url,sha256,size,notes,source,actor,published_at,paused_at,paused_by)
  SELECT product,version_key,version,quark_url,sha256,size,notes,source,actor,published_at,paused_at,paused_by FROM app_releases_before_channels;

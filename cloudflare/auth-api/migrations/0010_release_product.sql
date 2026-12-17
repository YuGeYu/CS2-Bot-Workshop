-- Existing downloads belong to the original Windows executable.
ALTER TABLE app_releases ADD COLUMN product TEXT NOT NULL DEFAULT 'legacy'
  CHECK (product IN ('legacy', 'cs2-bot-workshop'));

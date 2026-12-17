CREATE TABLE IF NOT EXISTS workshop_feedback (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL,
 category TEXT NOT NULL, description TEXT NOT NULL CHECK(length(description) BETWEEN 20 AND 200),
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workshop_feedback_user_time ON workshop_feedback(username,created_at DESC);

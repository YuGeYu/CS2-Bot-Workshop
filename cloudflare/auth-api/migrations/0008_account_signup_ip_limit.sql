ALTER TABLE accounts ADD COLUMN signup_ip_hash TEXT;

CREATE TABLE account_signup_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX account_signup_events_ip_idx ON account_signup_events(ip_hash);

CREATE TRIGGER account_signup_ip_limit BEFORE INSERT ON accounts
WHEN NEW.signup_ip_hash IS NOT NULL
AND (SELECT COUNT(*) FROM account_signup_events WHERE ip_hash=NEW.signup_ip_hash) >= 5
BEGIN
  SELECT RAISE(ABORT, 'ACCOUNT_IP_LIMIT');
END;

CREATE TRIGGER account_signup_ip_record AFTER INSERT ON accounts
WHEN NEW.signup_ip_hash IS NOT NULL
BEGIN
  INSERT INTO account_signup_events(ip_hash,created_at) VALUES(NEW.signup_ip_hash,NEW.created_at);
END;

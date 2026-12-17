ALTER TABLE accounts ADD COLUMN signup_ip TEXT;

CREATE INDEX accounts_signup_ip_idx ON accounts(signup_ip);

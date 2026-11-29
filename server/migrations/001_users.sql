-- Accounts for the Phase 2 API. Ids are opaque text, like every new record, so the React
-- route parameters work for both seeded slugs and generated ids.
--
-- Account deletion rules (see docs/phase2-contract.md). Later migrations that reference
-- users(id) must declare these actions so DELETE /api/users/me behaves as documented:
--   clubs.owner_id    REFERENCES users (id) ON DELETE RESTRICT  -> the API answers 409
--   events.creator_id REFERENCES users (id) ON DELETE RESTRICT  -> the API answers 409
--   rsvps.user_id     REFERENCES users (id) ON DELETE CASCADE   -> RSVPs go with the account
CREATE TABLE users (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  -- The API stores trimmed, lower-cased emails. The unique index below enforces
  -- case-insensitive uniqueness even if another code path forgets to normalize.
  email text NOT NULL,
  -- Only a bcrypt hash is stored (60 characters, "$2a$", "$2b$" or "$2y$" prefix).
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_name_valid CHECK (char_length(name) BETWEEN 2 AND 60 AND name = btrim(name)),
  CONSTRAINT users_email_valid CHECK (char_length(email) BETWEEN 3 AND 254 AND email = btrim(email)),
  CONSTRAINT users_password_hash_valid CHECK (
    char_length(password_hash) = 60 AND password_hash LIKE '$2_$%'
  )
);

CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

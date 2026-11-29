CREATE TABLE clubs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  owner_id text NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 60),
  initials text NOT NULL CHECK (char_length(initials) BETWEEN 1 AND 8),
  members integer NOT NULL CHECK (members >= 0),
  tagline text NOT NULL CHECK (char_length(tagline) BETWEEN 1 AND 160),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 4000),
  contact text NOT NULL CHECK (char_length(contact) BETWEEN 1 AND 254),
  founded integer NOT NULL CHECK (founded BETWEEN 1000 AND 9999)
);

CREATE INDEX clubs_owner_idx ON clubs (owner_id);

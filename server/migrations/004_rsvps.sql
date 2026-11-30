CREATE TABLE rsvps (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  UNIQUE (user_id, event_id)
);

-- The unique index starts with user_id; event counts and event deletion need the reverse lookup.
CREATE INDEX rsvps_event_idx ON rsvps (event_id);

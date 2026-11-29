-- Events schema for Phase 2 (Zeid).
--
-- IDs use opaque text so both seeded Phase 1 slugs (e.g. "web-workshop") and
-- database-generated UUID strings work seamlessly with React route parameters.
--
-- Foreign-key and concurrency rules (see docs/phase2-contract.md):
--   creator_id REFERENCES users (id) ON DELETE RESTRICT
--     -> blocks account deletion with 409 ACCOUNT_HAS_DEPENDENCIES while hosting events.
--   club_id REFERENCES clubs (id) ON DELETE RESTRICT
--     -> blocks club deletion with 409 CLUB_HAS_EVENTS while any event references the club.
--   rsvps.event_id (in 004_rsvps.sql) must declare REFERENCES events (id) ON DELETE CASCADE
--     -> deleting an event automatically removes its RSVP rows.
--   Capacity updates and RSVP joins both lock the target events row with SELECT ... FOR UPDATE
--     inside a transaction so simultaneous requests cannot overbook an event.
CREATE TABLE events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  creator_id text NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  club_id text NOT NULL REFERENCES clubs (id) ON DELETE RESTRICT,
  title text NOT NULL,
  summary text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  location text NOT NULL,
  -- Stored as campus wall-clock text (YYYY-MM-DD and HH:mm in APP_TIME_ZONE) so pg never
  -- shifts calendar days across server time zones; starts_at stores the exact UTC instant.
  event_date text NOT NULL,
  event_time text NOT NULL,
  starts_at timestamptz NOT NULL,
  capacity integer NOT NULL,
  bring text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_title_valid CHECK (
    char_length(title) BETWEEN 5 AND 100 AND title = btrim(title)
  ),
  CONSTRAINT events_summary_valid CHECK (
    char_length(summary) BETWEEN 10 AND 160 AND summary = btrim(summary)
  ),
  CONSTRAINT events_description_valid CHECK (
    char_length(description) BETWEEN 20 AND 4000 AND description = btrim(description)
  ),
  CONSTRAINT events_category_valid CHECK (
    category IN (
      'Technology',
      'Arts & Culture',
      'Outdoors',
      'Entrepreneurship',
      'Music',
      'Community'
    )
  ),
  CONSTRAINT events_location_valid CHECK (
    char_length(location) BETWEEN 3 AND 120 AND location = btrim(location)
  ),
  CONSTRAINT events_date_format_valid CHECK (event_date ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT events_time_format_valid CHECK (event_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  CONSTRAINT events_capacity_valid CHECK (capacity BETWEEN 1 AND 500),
  CONSTRAINT events_bring_valid CHECK (
    cardinality(bring) <= 10
    AND array_position(bring, NULL) IS NULL
    AND array_position(bring, '') IS NULL
    AND char_length(array_to_string(bring, '')) <= 1600
  )
);

CREATE INDEX events_starts_at_idx ON events (starts_at, id);
CREATE INDEX events_club_id_idx ON events (club_id);
CREATE INDEX events_creator_id_idx ON events (creator_id);
CREATE INDEX events_event_date_idx ON events (event_date);

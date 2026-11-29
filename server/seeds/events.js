import { createSeedEvents } from '../../src/data/seed.js';
import { campusToday, wallTimeToUtcIso } from '../src/events/time.js';

/**
 * Build the nine Phase 1 demo events with dates anchored to the campus calendar
 * and creator ownership assigned to one or more registered demo user IDs.
 */
export function buildSeedEvents(creatorIds, { now = new Date(), timeZone = 'Asia/Beirut' } = {}) {
  const owners = Array.isArray(creatorIds)
    ? creatorIds.filter(Boolean)
    : [creatorIds].filter(Boolean);
  if (!owners.length) {
    throw new Error('Provide at least one registered user ID to own the seeded events.');
  }

  // Anchor Phase 1's relative day offsets to today's date in the campus timezone.
  const [year, month, day] = campusToday(now, timeZone).split('-').map(Number);
  const templates = createSeedEvents(new Date(year, month - 1, day));

  return templates.map((event, index) => ({
    id: event.id,
    creator_id: owners[index % owners.length],
    club_id: event.clubId,
    title: event.title,
    summary: event.summary,
    description: event.description,
    category: event.category,
    location: event.location,
    event_date: event.date,
    event_time: event.time,
    starts_at: wallTimeToUtcIso(event.date, event.time, timeZone),
    capacity: event.capacity,
    bring: event.bring,
  }));
}

/**
 * Insert the nine Phase 1 demo events while keeping existing slugs, creators, and edits intact.
 * Requires the six demo clubs from `server/seeds/clubs.js` to be present first.
 */
export async function seedEvents(pool, creatorIds, options = {}) {
  const records = buildSeedEvents(creatorIds, options);
  return pool.query(
    `INSERT INTO events (
       id, creator_id, club_id, title, summary, description,
       category, location, event_date, event_time, starts_at, capacity, bring
     )
     SELECT
       item.id, item.creator_id, item.club_id, item.title, item.summary, item.description,
       item.category, item.location, item.event_date, item.event_time,
       item.starts_at, item.capacity, item.bring
     FROM jsonb_to_recordset($1::jsonb) AS item(
       id text,
       creator_id text,
       club_id text,
       title text,
       summary text,
       description text,
       category text,
       location text,
       event_date text,
       event_time text,
       starts_at timestamptz,
       capacity integer,
       bring text[]
     )
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(records)],
  );
}

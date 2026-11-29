import { clubs } from '../../src/data/seed.js';

// The six Phase 1 slugs are deep links. A retry only fills missing profiles.
export async function seedClubs(pool, ownerId) {
  return pool.query(
    `INSERT INTO clubs
       (owner_id, id, name, category, initials, members, tagline, description, contact, founded)
     SELECT $1, profile.* FROM jsonb_to_recordset($2::jsonb) AS profile(
       id text, name text, category text, initials text, members integer,
       tagline text, description text, contact text, founded integer
     )
     ON CONFLICT (id) DO NOTHING`,
    [ownerId, JSON.stringify(clubs)],
  );
}

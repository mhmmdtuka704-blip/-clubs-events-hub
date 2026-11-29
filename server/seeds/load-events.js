import { readDatabaseUrl } from '../src/config.js';
import { createPool } from '../src/db.js';
import { seedEvents } from './events.js';

/**
 * CLI helper to populate the nine Phase 1 demo events into a migrated database.
 * Accepts one or two registered user IDs (e.g. Alex and Maya) after clubs are seeded.
 */
const creatorIds = process.argv.slice(2).filter(Boolean);
if (!creatorIds.length) {
  throw new Error(
    'Pass one or more registered user IDs (after seeding clubs) to own the demo events.',
  );
}

const timeZone = process.env.APP_TIME_ZONE?.trim() || 'Asia/Beirut';
const pool = createPool(readDatabaseUrl());
try {
  const { rowCount } = await seedEvents(pool, creatorIds, { timeZone });
  console.log(`Added ${rowCount} demo events.`);
} catch {
  console.error(
    'Could not seed events. Ensure migrations ran, demo clubs exist, and creator user IDs are valid.',
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}

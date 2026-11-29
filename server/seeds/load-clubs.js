import { readDatabaseUrl } from '../src/config.js';
import { createPool } from '../src/db.js';
import { seedClubs } from './clubs.js';

const ownerId = process.argv[2];
if (!ownerId) throw new Error('Pass the user ID of the registered demo owner.');
const pool = createPool(readDatabaseUrl());
try {
  const { rowCount } = await seedClubs(pool, ownerId);
  console.log(`Added ${rowCount} demo club profiles.`);
} catch {
  console.error('Could not seed clubs. Check the database, migrations and registered owner ID.');
  process.exitCode = 1;
} finally {
  await pool.end();
}

import { readDatabaseUrl } from './config.js';
import { createPool } from './db.js';
import { runMigrations } from './migrate.js';

let pool;
try {
  pool = createPool(readDatabaseUrl());
  const files = await runMigrations(pool);
  console.info(files.length ? `Applied: ${files.join(', ')}` : 'Database migrations are current.');
} catch (error) {
  const message = error.code ? `Database migration failed (${error.code}).` : error.message;
  console.error(message);
  process.exitCode = 1;
} finally {
  await pool?.end();
}

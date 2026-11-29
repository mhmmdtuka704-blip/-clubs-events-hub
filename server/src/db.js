import pg from 'pg';

export function createPool(databaseUrl, { logger = console } = {}) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    max: 5,
  });
  // An idle connection can fail after a provider restarts the database.
  pool.on('error', () => logger.error('An idle PostgreSQL connection failed.'));
  return pool;
}

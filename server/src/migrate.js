import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultFolder = fileURLToPath(new URL('../migrations/', import.meta.url));

export async function runMigrations(pool, folder = defaultFolder) {
  const files = (await readdir(folder)).filter((file) => file.endsWith('.sql')).sort();
  const versions = new Set();
  const migrations = [];
  for (const file of files) {
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(file)) throw new Error(`Invalid migration name: ${file}`);
    const version = file.slice(0, 3);
    if (versions.has(version)) throw new Error(`Duplicate migration version: ${version}`);
    versions.add(version);
    const sql = (await readFile(resolve(folder, file), 'utf8')).replace(/\r\n/g, '\n');
    migrations.push({ file, sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }

  const client = await pool.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    // Concurrent deploys share this transaction lock so each migration runs once.
    await client.query('SELECT pg_advisory_xact_lock(443, 2)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query('SELECT filename, checksum FROM schema_migrations');
    const applied = new Map(rows.map(({ filename, checksum }) => [filename, checksum]));
    const sourceFiles = new Set(files);
    for (const file of applied.keys()) {
      if (!sourceFiles.has(file)) throw new Error(`Applied migration is missing: ${file}`);
    }
    const completed = [];
    for (const { file, sql, checksum } of migrations) {
      if (applied.has(file)) {
        if (applied.get(file) !== checksum) throw new Error(`Applied migration changed: ${file}`);
        continue;
      }
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
      } catch (error) {
        throw new Error(`Migration ${file} failed (${error.code ?? 'database error'}).`, {
          cause: error,
        });
      }
      completed.push(file);
    }
    await client.query('COMMIT');
    return completed;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackFailure) {
      rollbackError = rollbackFailure;
    }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}

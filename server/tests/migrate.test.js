import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

const testUrl = process.env.TEST_DATABASE_URL;

test(
  'PostgreSQL migrations apply once, roll back failed changes and reject changed history',
  { skip: testUrl ? false : 'Set TEST_DATABASE_URL to test against PostgreSQL.' },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), 'campus-migrations-'));
    const schema = `campus_test_${randomUUID().replaceAll('-', '')}`;
    const control = createPool(testUrl);
    let pool;
    try {
      await control.query(`CREATE SCHEMA ${schema}`);
      const isolatedUrl = new URL(testUrl);
      isolatedUrl.searchParams.set('options', `-c search_path=${schema}`);
      pool = createPool(isolatedUrl.toString());
      const fixture = '001_sample.sql';
      const fixturePath = join(folder, fixture);
      const sql = 'CREATE TABLE sample (id integer PRIMARY KEY); INSERT INTO sample VALUES (1);';
      await writeFile(fixturePath, sql);

      const applied = await Promise.all([runMigrations(pool, folder), runMigrations(pool, folder)]);
      assert.deepEqual(applied.flat(), [fixture]);
      assert.deepEqual(await runMigrations(pool, folder), []);
      assert.deepEqual((await pool.query('SELECT id FROM sample')).rows, [{ id: 1 }]);

      const brokenPath = join(folder, '002_broken.sql');
      await writeFile(brokenPath, 'CREATE TABLE rolled_back (id integer); SELECT * FROM no_table;');
      await assert.rejects(runMigrations(pool, folder), /Migration 002_broken.sql failed/);
      assert.equal(
        (await pool.query("SELECT to_regclass('rolled_back') AS table_name")).rows[0].table_name,
        null,
      );
      assert.deepEqual((await pool.query('SELECT filename FROM schema_migrations')).rows, [
        { filename: fixture },
      ]);

      await writeFile(fixturePath, `${sql}\n-- modified after applying`);
      await assert.rejects(runMigrations(pool, folder), /Applied migration changed/);
    } finally {
      await pool?.end();
      try {
        await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await control.end();
        await rm(folder, { recursive: true, force: true });
      }
    }
  },
);

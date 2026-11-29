import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createPool } from './db.js';

try {
  const config = readConfig();
  const pool = createPool(config.databaseUrl);
  const server = createApp({ pool, config }).listen(config.port, config.host, () => {
    console.info(`Campus API listening on ${config.host}:${config.port}`);
  });
  server.on('error', async (error) => {
    console.error(`The API could not listen (${error.code ?? 'server error'}).`);
    process.exitCode = 1;
    await pool.end();
  });
  const stop = () => server.close(() => void pool.end());
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

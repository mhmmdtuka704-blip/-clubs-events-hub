import { Router } from 'express';
import { HttpError } from './errors.js';

export function createApiRouter({ pool }) {
  const router = Router();
  router.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
    } catch {
      throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable.');
    }
    res.json({ status: 'ok' });
  });

  return router;
}

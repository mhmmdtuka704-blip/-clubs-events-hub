import { Router } from 'express';
import { createAuthMiddleware } from './auth/middleware.js';
import { createAccountRouter } from './auth/routes.js';
import { createClubsRouter } from './clubs/routes.js';
import { createEventsRouter } from './events/routes.js';
import { createRsvpRouter } from './rsvps/routes.js';
import { HttpError } from './errors.js';

export function createApiRouter({ pool, config }) {
  const router = Router();
  // Shared by every feature router that needs to know who is calling. Pass it along as
  // `auth`, for example: router.use('/events', createEventsRouter({ pool, config, auth })).
  const auth = createAuthMiddleware({ pool, config });
  router.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
    } catch {
      throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable.');
    }
    res.json({ status: 'ok' });
  });
  router.use(createAccountRouter({ pool, config, auth }));
  router.use('/clubs', createClubsRouter({ pool, auth }));
  router.use('/events', createEventsRouter({ pool, config, auth }));
  router.use(createRsvpRouter({ pool, config, auth }));

  return router;
}

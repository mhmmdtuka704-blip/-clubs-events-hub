import { Router } from 'express';
import { HttpError } from '../errors.js';
import {
  createEvent,
  deleteEvent,
  eventNotFound,
  findEventById,
  listEvents,
  updateEvent,
} from './store.js';
import { validateEventFilters, validateEventInput } from './validation.js';

/**
 * Express router for `/api/events`.
 *
 * Public reads (`GET /` and `GET /:id`) use `auth.optionalAuth` so guests receive
 * `viewerHasRsvp: false` and `viewerCanManage: false`, signed-in users get personalized
 * flags, and invalid/expired tokens are still rejected with 401.
 * Passing `?mine=true` requires a signed-in viewer.
 * Mutations (`POST`, `PATCH`, `DELETE`) derive `creatorId` strictly from `req.user.id`.
 */
export function createEventsRouter({ pool, config, auth }) {
  const router = Router();
  const timeZone = config?.timeZone || 'Asia/Beirut';
  const clock = config?.now ?? (() => new Date());

  router.param('id', (_req, _res, next, id) =>
    next(id.includes('\0') || [...id].length > 120 ? eventNotFound() : undefined),
  );

  router.get('/', auth.optionalAuth, async (req, res) => {
    const filters = validateEventFilters(req.query);
    if (filters.mine && !req.user) {
      res.set('WWW-Authenticate', 'Bearer');
      throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to view your events.');
    }
    const items = await listEvents(pool, filters, {
      viewerId: req.user?.id ?? null,
      now: clock(),
      timeZone,
    });
    res.json({ items });
  });

  router.get('/:id', auth.optionalAuth, async (req, res) => {
    const event = await findEventById(pool, req.params.id, {
      viewerId: req.user?.id ?? null,
    });
    if (!event) throw eventNotFound();
    res.json(event);
  });

  router.post('/', auth.requireAuth, async (req, res) => {
    const input = validateEventInput(req.body, { now: clock(), timeZone });
    try {
      const created = await createEvent(pool, req.user.id, input);
      res.status(201).json(created);
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        res.set('WWW-Authenticate', 'Bearer');
      }
      throw error;
    }
  });

  router.patch('/:id', auth.requireAuth, async (req, res) => {
    const patch = validateEventInput(req.body, {
      partial: true,
      now: clock(),
      timeZone,
    });
    const updated = await updateEvent(pool, req.params.id, req.user.id, patch, {
      now: clock(),
      timeZone,
    });
    res.json(updated);
  });

  router.delete('/:id', auth.requireAuth, async (req, res) => {
    await deleteEvent(pool, req.params.id, req.user.id);
    res.status(204).end();
  });

  return router;
}

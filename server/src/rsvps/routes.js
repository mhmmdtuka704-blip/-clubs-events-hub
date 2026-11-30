import { Router } from 'express';
import { HttpError } from '../errors.js';
import { eventNotFound, withLockedEvent } from '../events/store.js';

function noPayload(req, _res, next) {
  if (req.body !== undefined && (Array.isArray(req.body) || Object.keys(req.body).length)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'This operation takes no request fields.');
  }
  next();
}

export function createRsvpRouter({ pool, config, auth }) {
  const router = Router();
  const clock = config.now ?? (() => new Date());
  router.param('id', (_req, _res, next, id) =>
    next(id.includes('\0') || [...id].length > 120 ? eventNotFound() : undefined),
  );

  router.get('/users/me/rsvps', auth.requireAuth, async (req, res) => {
    const { rows } = await pool.query(
      'SELECT id, event_id AS "eventId" FROM rsvps WHERE user_id = $1 ORDER BY event_id',
      [req.user.id],
    );
    res.json({ items: rows });
  });

  router.post('/events/:id/rsvps', auth.requireAuth, noPayload, async (req, res) => {
    const userId = req.user.id;
    const eventId = req.params.id;
    try {
      const saved = await withLockedEvent(pool, eventId, async (db, event) => {
        if (!event) throw eventNotFound();
        const {
          rows: [seats],
        } = await db.query(
          'SELECT count(*)::int AS booked, bool_or(user_id = $2) AS joined FROM rsvps WHERE event_id = $1',
          [eventId, userId],
        );
        if (seats.joined) throw new HttpError(409, 'ALREADY_RSVPED', 'You already have a place.');
        // Read the clock after acquiring the event lock, including any wait for another writer.
        if (new Date(event.startsAt) <= clock())
          throw new HttpError(409, 'EVENT_STARTED', 'This event has already started.');
        if (seats.booked >= event.capacity)
          throw new HttpError(409, 'EVENT_FULL', 'This event is full.');
        const { rows } = await db.query(
          'INSERT INTO rsvps (user_id, event_id) VALUES ($1, $2) RETURNING id, event_id AS "eventId"',
          [userId, eventId],
        );
        return rows[0];
      });
      res.status(201).json(saved);
    } catch (error) {
      if (error.code === '23503' && error.constraint === 'rsvps_user_id_fkey') {
        res.set('WWW-Authenticate', 'Bearer');
        throw new HttpError(401, 'INVALID_TOKEN', 'The account no longer exists.');
      }
      throw error;
    }
  });

  router.delete('/events/:id/rsvps/me', auth.requireAuth, noPayload, async (req, res) => {
    await pool.query('DELETE FROM rsvps WHERE event_id = $1 AND user_id = $2', [
      req.params.id,
      req.user.id,
    ]);
    res.status(204).end();
  });
  return router;
}

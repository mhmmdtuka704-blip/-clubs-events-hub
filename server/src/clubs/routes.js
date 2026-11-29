import { Router } from 'express';
import { HttpError } from '../errors.js';
import { validateProfile } from './profile.js';

const columns =
  'id, owner_id AS "ownerId", name, category, initials, members, tagline, description, contact, founded';
const notFound = () => new HttpError(404, 'CLUB_NOT_FOUND', 'Club not found.');

async function explainMiss(pool, id) {
  const club = await pool.query('SELECT 1 FROM clubs WHERE id = $1', [id]);
  if (!club.rowCount) throw notFound();
  throw new HttpError(403, 'NOT_CLUB_OWNER', 'Only the club owner can change this profile.');
}

export function createClubsRouter({ pool, auth }) {
  const router = Router();
  router.param('id', (_req, _res, next, id) => next(id.includes('\0') ? notFound() : undefined));

  router.get('/', async (_req, res) => {
    const { rows } = await pool.query(`SELECT ${columns} FROM clubs ORDER BY name, id`);
    res.json({ items: rows });
  });

  router.get('/:id', async (req, res) => {
    const { rows } = await pool.query(`SELECT ${columns} FROM clubs WHERE id = $1`, [
      req.params.id,
    ]);
    if (!rows.length) throw notFound();
    res.json(rows[0]);
  });

  router.post('/', auth.requireAuth, async (req, res) => {
    const { name, category, initials, members, tagline, description, contact, founded } =
      validateProfile(req.body);
    try {
      const { rows } = await pool.query(
        `INSERT INTO clubs
           (owner_id, name, category, initials, members, tagline, description, contact, founded)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${columns}`,
        [req.user.id, name, category, initials, members, tagline, description, contact, founded],
      );
      res.status(201).json(rows[0]);
    } catch (error) {
      // The account may have been removed since requireAuth looked it up.
      if (error.code === '23503' && error.constraint === 'clubs_owner_id_fkey') {
        res.set('WWW-Authenticate', 'Bearer');
        throw new HttpError(401, 'INVALID_TOKEN', 'The account no longer exists.');
      }
      throw error;
    }
  });

  router.patch('/:id', auth.requireAuth, async (req, res) => {
    const profile = validateProfile(req.body, { partial: true });
    // Only validated profile keys reach SQL identifiers. Values are always parameters.
    const assignments = Object.keys(profile).map((key, index) => `${key} = $${index + 3}`);
    const { rows } = await pool.query(
      `UPDATE clubs SET ${assignments.join(', ')}
       WHERE id = $1 AND owner_id = $2 RETURNING ${columns}`,
      [req.params.id, req.user.id, ...Object.values(profile)],
    );
    if (!rows.length) await explainMiss(pool, req.params.id);
    res.json(rows[0]);
  });

  router.delete('/:id', auth.requireAuth, async (req, res) => {
    try {
      const { rowCount } = await pool.query('DELETE FROM clubs WHERE id = $1 AND owner_id = $2', [
        req.params.id,
        req.user.id,
      ]);
      if (!rowCount) await explainMiss(pool, req.params.id);
      res.status(204).end();
    } catch (error) {
      // PostgreSQL arbitrates concurrent event creation and club deletion through the FK.
      if (error.code === '23503') {
        throw new HttpError(409, 'CLUB_HAS_EVENTS', 'Remove or reassign all events for this club.');
      }
      throw error;
    }
  });

  return router;
}

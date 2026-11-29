import { HttpError } from '../errors.js';
import { campusToday, campusWeekRange } from './time.js';
import { resolveFutureStartsAt } from './validation.js';

/**
 * PostgreSQL persistence, search/filter queries, and row-level locking for events.
 *
 * Concurrency and FK coordination with clubs, users, and RSVPs:
 * - Both `updateEvent` (capacity/schedule edits) and RSVP admission (`POST /events/:id/rsvps`)
 *   should acquire `FOR UPDATE` on the target `events` row via `withLockedEvent` so two
 *   concurrent transactions cannot overbook an event or shrink capacity below booked seats.
 * - `rsvpCount` and `viewerHasRsvp` automatically query `rsvps` once `004_rsvps.sql` is applied,
 *   returning `0` and `false` beforehand so Round 1 works cleanly on its own.
 */

const BASE_COLUMNS = `
  e.id,
  e.creator_id AS "creatorId",
  e.club_id AS "clubId",
  e.title,
  e.summary,
  e.description,
  e.category,
  e.location,
  e.event_date AS "date",
  e.event_time AS "time",
  e.starts_at AS "startsAt",
  e.capacity,
  e.bring
`;

const FIELD_TO_COLUMN = {
  clubId: 'club_id',
  title: 'title',
  summary: 'summary',
  description: 'description',
  category: 'category',
  location: 'location',
  date: 'event_date',
  time: 'event_time',
  startsAt: 'starts_at',
  capacity: 'capacity',
  bring: 'bring',
};

export const eventNotFound = () => new HttpError(404, 'EVENT_NOT_FOUND', 'Event not found.');

const invalidClubError = () =>
  new HttpError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', {
    clubId: 'Choose one of the available clubs.',
  });

function escapeLikePattern(word) {
  return word.replace(/[\\%_]/g, '\\$&');
}

function formatEventRow(row, viewerId = null) {
  const startsAt =
    row.startsAt instanceof Date
      ? row.startsAt.toISOString()
      : new Date(row.startsAt).toISOString();
  return {
    id: row.id,
    creatorId: row.creatorId,
    clubId: row.clubId,
    title: row.title,
    summary: row.summary,
    description: row.description,
    category: row.category,
    location: row.location,
    date: row.date,
    time: row.time,
    startsAt,
    capacity: Number(row.capacity),
    bring: Array.isArray(row.bring) ? row.bring : [],
    rsvpCount: Number(row.rsvpCount ?? 0),
    viewerHasRsvp: Boolean(viewerId && row.viewerHasRsvp),
    viewerCanManage: Boolean(viewerId && row.creatorId === viewerId),
  };
}

/**
 * Check whether `004_rsvps.sql` has been applied in the active PostgreSQL schema.
 * Unqualified `to_regclass('rsvps')` honors session `search_path` in isolated test schemas.
 */
export async function hasRsvpsTable(db) {
  const { rows } = await db.query(`SELECT to_regclass('rsvps') IS NOT NULL AS "exists"`);
  return Boolean(rows[0]?.exists);
}

/**
 * Return the authoritative RSVP count for `eventId` inside an active client or pool.
 */
export async function countEventRsvps(db, eventId) {
  if (!(await hasRsvpsTable(db))) return 0;
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS "count" FROM rsvps WHERE event_id = $1`,
    [eventId],
  );
  return Number(rows[0]?.count ?? 0);
}

async function viewerBookedEvent(db, eventId, viewerId, rsvpsReady) {
  if (!viewerId || !rsvpsReady) return false;
  const { rowCount } = await db.query(
    `SELECT 1 FROM rsvps WHERE event_id = $1 AND user_id = $2 LIMIT 1`,
    [eventId, viewerId],
  );
  return rowCount > 0;
}

async function ensureClubExists(db, clubId) {
  const { rowCount } = await db.query('SELECT 1 FROM clubs WHERE id = $1', [clubId]);
  if (!rowCount) throw invalidClubError();
}

/**
 * Run `work(client, lockedEvent)` inside a database transaction while holding a
 * `SELECT ... FOR UPDATE` row lock on `events.id = eventId`.
 *
 * Shared contract for Bleik's Round 2 RSVP join (`POST /api/events/:id/rsvps`) and
 * Zeid's `PATCH /api/events/:id` so capacity checks and seat reservations serialize cleanly.
 */
export async function withLockedEvent(pool, eventId, work) {
  const client = await pool.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT ${BASE_COLUMNS}
       FROM events e
       WHERE e.id = $1
       FOR UPDATE`,
      [eventId],
    );
    const result = await work(client, rows[0] ?? null);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rbFailure) {
      rollbackError = rbFailure;
    }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}

/**
 * List events ordered chronologically (`starts_at ASC, id ASC`), applying multi-word
 * cross-field search and combined club, category, date, period, and creator filters.
 */
export async function listEvents(
  pool,
  filters,
  { viewerId = null, now = new Date(), timeZone = 'Asia/Beirut' } = {},
) {
  const rsvpsReady = await hasRsvpsTable(pool);
  const params = [];
  const conditions = [];

  const pushParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  let rsvpSelect = '0::int AS "rsvpCount", false AS "viewerHasRsvp"';
  if (rsvpsReady) {
    const viewerExpr = viewerId
      ? `EXISTS (SELECT 1 FROM rsvps vr WHERE vr.event_id = e.id AND vr.user_id = ${pushParam(viewerId)})`
      : 'false';
    rsvpSelect = `
      (SELECT COUNT(*)::int FROM rsvps r WHERE r.event_id = e.id) AS "rsvpCount",
      ${viewerExpr} AS "viewerHasRsvp"
    `;
  }

  // Every query word must match at least one of title, summary, or location (any word order).
  for (const word of filters.words) {
    const pattern = pushParam(`%${escapeLikePattern(word)}%`);
    conditions.push(
      `(e.title ILIKE ${pattern} ESCAPE '\\' OR e.summary ILIKE ${pattern} ESCAPE '\\' OR e.location ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (filters.club) {
    conditions.push(`e.club_id = ${pushParam(filters.club)}`);
  }
  if (filters.category) {
    conditions.push(`e.category = ${pushParam(filters.category)}`);
  }
  if (filters.date) {
    conditions.push(`e.event_date = ${pushParam(filters.date)}`);
  }
  if (filters.period === 'today') {
    conditions.push(`e.event_date = ${pushParam(campusToday(now, timeZone))}`);
  } else if (filters.period === 'week') {
    const week = campusWeekRange(now, timeZone);
    conditions.push(
      `e.event_date >= ${pushParam(week.start)} AND e.event_date < ${pushParam(week.end)}`,
    );
  }
  if (filters.mine) {
    conditions.push(`e.creator_id = ${pushParam(viewerId)}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT ${BASE_COLUMNS}, ${rsvpSelect}
     FROM events e
     ${whereClause}
     ORDER BY e.starts_at ASC, e.id ASC`,
    params,
  );

  return rows.map((row) => formatEventRow(row, viewerId));
}

/**
 * Fetch a single event with its RSVP count and viewer state, or return `null` when absent.
 */
export async function findEventById(pool, eventId, { viewerId = null } = {}) {
  const rsvpsReady = await hasRsvpsTable(pool);
  const params = [eventId];

  let rsvpSelect = '0::int AS "rsvpCount", false AS "viewerHasRsvp"';
  if (rsvpsReady) {
    const viewerExpr = viewerId
      ? `EXISTS (SELECT 1 FROM rsvps vr WHERE vr.event_id = e.id AND vr.user_id = $${params.push(viewerId)})`
      : 'false';
    rsvpSelect = `
      (SELECT COUNT(*)::int FROM rsvps r WHERE r.event_id = e.id) AS "rsvpCount",
      ${viewerExpr} AS "viewerHasRsvp"
    `;
  }

  const { rows } = await pool.query(
    `SELECT ${BASE_COLUMNS}, ${rsvpSelect}
     FROM events e
     WHERE e.id = $1`,
    params,
  );

  return rows.length ? formatEventRow(rows[0], viewerId) : null;
}

/**
 * Insert a new event owned by `creatorId` after verifying the hosting club exists.
 */
export async function createEvent(pool, creatorId, input) {
  await ensureClubExists(pool, input.clubId);

  try {
    const { rows } = await pool.query(
      `INSERT INTO events (
         creator_id, club_id, title, summary, description,
         category, location, event_date, event_time, starts_at, capacity, bring
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING ${BASE_COLUMNS.replaceAll('e.', '')}`,
      [
        creatorId,
        input.clubId,
        input.title,
        input.summary,
        input.description,
        input.category,
        input.location,
        input.date,
        input.time,
        input.startsAt,
        input.capacity,
        input.bring,
      ],
    );
    return formatEventRow({ ...rows[0], rsvpCount: 0, viewerHasRsvp: false }, creatorId);
  } catch (error) {
    if (error.code === '23503') {
      if (error.constraint === 'events_club_id_fkey') throw invalidClubError();
      if (error.constraint === 'events_creator_id_fkey') {
        throw new HttpError(401, 'INVALID_TOKEN', 'The account no longer exists.');
      }
    }
    throw error;
  }
}

/**
 * Update an event inside a `FOR UPDATE` row-locked transaction.
 * Enforces creator-only permission, future start time when schedule changes, and
 * ensures capacity never drops below the number of already-booked RSVPs.
 */
export async function updateEvent(
  pool,
  eventId,
  actorId,
  patch,
  { now = new Date(), timeZone = 'Asia/Beirut' } = {},
) {
  return withLockedEvent(pool, eventId, async (client, current) => {
    if (!current) throw eventNotFound();
    if (current.creatorId !== actorId) {
      throw new HttpError(
        403,
        'NOT_EVENT_CREATOR',
        'Only the event creator can modify this event.',
      );
    }

    const updates = { ...patch };
    if (Object.hasOwn(updates, 'date') || Object.hasOwn(updates, 'time')) {
      const nextDate = updates.date ?? current.date;
      const nextTime = updates.time ?? current.time;
      updates.startsAt = resolveFutureStartsAt(nextDate, nextTime, { now, timeZone });
    }

    if (Object.hasOwn(updates, 'clubId') && updates.clubId !== current.clubId) {
      await ensureClubExists(client, updates.clubId);
    }

    const rsvpsReady = await hasRsvpsTable(client);
    const rsvpCount = rsvpsReady
      ? Number(
          (
            await client.query(`SELECT COUNT(*)::int AS "count" FROM rsvps WHERE event_id = $1`, [
              eventId,
            ])
          ).rows[0]?.count ?? 0,
        )
      : 0;

    if (Object.hasOwn(updates, 'capacity') && updates.capacity < rsvpCount) {
      const message = `At least ${rsvpCount} students have already RSVP'd. Capacity cannot be smaller.`;
      throw new HttpError(409, 'CAPACITY_BELOW_RSVPS', message, { capacity: message });
    }

    const columns = [];
    const values = [eventId, actorId];
    for (const [field, column] of Object.entries(FIELD_TO_COLUMN)) {
      if (!Object.hasOwn(updates, field)) continue;
      values.push(updates[field]);
      columns.push(`${column} = $${values.length}`);
    }
    columns.push('updated_at = now()');

    try {
      const { rows } = await client.query(
        `UPDATE events e
         SET ${columns.join(', ')}
         WHERE e.id = $1 AND e.creator_id = $2
         RETURNING ${BASE_COLUMNS}`,
        values,
      );
      const viewerHasRsvp = await viewerBookedEvent(client, eventId, actorId, rsvpsReady);
      return formatEventRow({ ...rows[0], rsvpCount, viewerHasRsvp }, actorId);
    } catch (error) {
      if (error.code === '23503' && error.constraint === 'events_club_id_fkey') {
        throw invalidClubError();
      }
      throw error;
    }
  });
}

/**
 * Delete an event as its creator. Once `004_rsvps.sql` lands (`ON DELETE CASCADE`),
 * PostgreSQL removes all dependent RSVP rows atomically in the same statement.
 */
export async function deleteEvent(pool, eventId, actorId) {
  const { rowCount } = await pool.query('DELETE FROM events WHERE id = $1 AND creator_id = $2', [
    eventId,
    actorId,
  ]);
  if (rowCount) return;

  const existing = await pool.query('SELECT 1 FROM events WHERE id = $1', [eventId]);
  if (!existing.rowCount) throw eventNotFound();
  throw new HttpError(403, 'NOT_EVENT_CREATOR', 'Only the event creator can delete this event.');
}

import { categories } from '../../../src/data/seed.js';
import { HttpError } from '../errors.js';
import { isValidCalendarDate, isValidWallTime, wallTimeToUtcIso } from './time.js';

/**
 * Server-side input and query validation for `/api/events`.
 *
 * Enforces the same field bounds as Phase 1 (`src/lib/model.js`), counting string lengths
 * in Unicode code points (`[...text].length`) so validation matches PostgreSQL `char_length`.
 */

export const eventInputProperties = {
  title: { type: 'string', minLength: 5, maxLength: 100 },
  summary: { type: 'string', minLength: 10, maxLength: 160 },
  description: { type: 'string', minLength: 20, maxLength: 4000 },
  clubId: { type: 'string', minLength: 1, maxLength: 120 },
  category: { type: 'string', enum: categories },
  location: { type: 'string', minLength: 3, maxLength: 120 },
  date: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'Campus calendar date (YYYY-MM-DD) in APP_TIME_ZONE.',
  },
  time: {
    type: 'string',
    pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
    description: '24-hour campus wall time (HH:mm) in APP_TIME_ZONE.',
  },
  capacity: { type: 'integer', minimum: 1, maximum: 500 },
  bring: {
    type: 'array',
    maxItems: 10,
    items: { type: 'string', minLength: 1, maxLength: 160 },
    description: 'Optional list of preparation notes (up to 10 items, 160 characters each).',
  },
};

const TEXT_BOUNDS = [
  ['title', 'Title', 5, 100],
  ['summary', 'Summary', 10, 160],
  ['description', 'Description', 20, 4000],
  ['location', 'Location', 3, 120],
];

const ALLOWED_FILTER_KEYS = new Set(['q', 'club', 'category', 'date', 'period', 'mine']);
const MAX_SEARCH_LENGTH = 200;
const MAX_SEARCH_WORDS = 12;

function cleanText(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || value.includes('\0')) return null;
  return value.trim();
}

function codePoints(text) {
  return [...text].length;
}

/**
 * Convert validated `date` and `time` into a UTC `startsAt` timestamp and ensure
 * the resulting instant lies strictly in the future relative to `now`.
 */
export function resolveFutureStartsAt(
  date,
  time,
  { now = new Date(), timeZone = 'Asia/Beirut' } = {},
) {
  const startsAt = wallTimeToUtcIso(date, time, timeZone);
  if (Date.parse(startsAt) <= now.getTime()) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', {
      date: 'Choose an event date and time in the future.',
    });
  }
  return startsAt;
}

/**
 * Validate a create (`partial: false`) or update (`partial: true`) event request body.
 * Rejects unknown or server-owned properties such as `id` and `creatorId`.
 */
export function validateEventInput(
  body,
  { partial = false, now = new Date(), timeZone = 'Asia/Beirut' } = {},
) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Send a JSON object with event fields.');
  }

  const fields = Object.create(null);
  const cleaned = {};

  for (const key of Object.keys(body)) {
    if (!Object.hasOwn(eventInputProperties, key)) {
      fields[key] = 'This field cannot be set.';
    }
  }

  for (const [key, label, min, max] of TEXT_BOUNDS) {
    if (partial && !Object.hasOwn(body, key)) continue;
    const text = cleanText(body[key]);
    const length = text === null ? -1 : codePoints(text);
    if (text === null || length < min || length > max) {
      fields[key] = `${label} must contain ${min} to ${max} characters.`;
    } else {
      cleaned[key] = text;
    }
  }

  if (!partial || Object.hasOwn(body, 'clubId')) {
    const clubId = cleanText(body.clubId);
    if (!clubId || codePoints(clubId) > 120) {
      fields.clubId = 'Choose one of the available clubs.';
    } else {
      cleaned.clubId = clubId;
    }
  }

  if (!partial || Object.hasOwn(body, 'category')) {
    const category = cleanText(body.category);
    if (!category || !categories.includes(category)) {
      fields.category = 'Choose an available category.';
    } else {
      cleaned.category = category;
    }
  }

  let validDate = false;
  if (!partial || Object.hasOwn(body, 'date')) {
    const date = cleanText(body.date);
    if (!date || !isValidCalendarDate(date)) {
      fields.date = 'Choose a valid calendar date.';
    } else {
      cleaned.date = date;
      validDate = true;
    }
  }

  let validTime = false;
  if (!partial || Object.hasOwn(body, 'time')) {
    const time = cleanText(body.time);
    if (!time || !isValidWallTime(time)) {
      fields.time = 'Choose a valid time.';
    } else {
      cleaned.time = time;
      validTime = true;
    }
  }

  // On full creates (or patches that supply both date and time), verify the start is in the future.
  if (validDate && validTime) {
    const startsAt = wallTimeToUtcIso(cleaned.date, cleaned.time, timeZone);
    if (Date.parse(startsAt) <= now.getTime()) {
      fields.date = 'Choose an event date and time in the future.';
    } else {
      cleaned.startsAt = startsAt;
    }
  }

  if (!partial || Object.hasOwn(body, 'capacity')) {
    const capacity = body.capacity;
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
      fields.capacity = 'Capacity must be a whole number between 1 and 500.';
    } else {
      cleaned.capacity = capacity;
    }
  }

  if (!Object.hasOwn(body, 'bring')) {
    if (!partial) cleaned.bring = [];
  } else if (!Array.isArray(body.bring)) {
    fields.bring = 'Use up to 10 notes, each no longer than 160 characters.';
  } else {
    const notes = [];
    let invalidNote = false;
    for (const entry of body.bring) {
      const note = cleanText(entry);
      if (note === null) {
        invalidNote = true;
        break;
      }
      if (!note) continue;
      if (codePoints(note) > 160) {
        invalidNote = true;
        break;
      }
      notes.push(note);
    }
    if (invalidNote || notes.length > 10 || codePoints(notes.join('')) > 1600) {
      fields.bring = 'Use up to 10 notes, each no longer than 160 characters.';
    } else {
      cleaned.bring = notes;
    }
  }

  if (Object.keys(fields).length) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
  }
  return cleaned;
}

/**
 * Parse and validate query parameters for `GET /api/events`.
 * Preserves Phase 1 multi-word search tokenization alongside club, category, date, period, and mine.
 */
export function validateEventFilters(query = {}) {
  const fields = Object.create(null);

  for (const key of Object.keys(query)) {
    if (!ALLOWED_FILTER_KEYS.has(key)) {
      fields[key] = 'Unsupported filter parameter.';
    }
  }

  function readOptionalParam(name, maxLength) {
    const raw = query[name];
    if (raw === undefined || raw === '') return '';
    const cleaned = cleanText(raw);
    if (cleaned === null || codePoints(cleaned) > maxLength) {
      fields[name] = `Invalid ${name} filter.`;
      return '';
    }
    return cleaned;
  }

  const rawQuery = readOptionalParam('q', MAX_SEARCH_LENGTH);
  const words = rawQuery ? rawQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];
  if (words.length > MAX_SEARCH_WORDS) {
    fields.q = `Use at most ${MAX_SEARCH_WORDS} search words.`;
  }

  const club = readOptionalParam('club', 120);
  const category = readOptionalParam('category', 60);

  const date = readOptionalParam('date', 10);
  if (date && !isValidCalendarDate(date) && !fields.date) {
    fields.date = 'Choose a valid calendar date.';
  }

  const period = readOptionalParam('period', 16);
  if (period && period !== 'today' && period !== 'week' && !fields.period) {
    fields.period = 'Period must be today or week.';
  }

  const mineRaw = readOptionalParam('mine', 10);
  let mine = false;
  if (mineRaw === 'true') {
    mine = true;
  } else if (mineRaw && mineRaw !== 'false' && !fields.mine) {
    fields.mine = 'Mine filter must be true or false.';
  }

  if (Object.keys(fields).length) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid event filter parameters.', fields);
  }

  return { words, club, category, date, period, mine };
}

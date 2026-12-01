/**
 * Campus wall-clock helpers for event dates, times, and filter windows.
 *
 * Event `date` (YYYY-MM-DD) and `time` (HH:mm) represent wall time in `APP_TIME_ZONE`
 * (defaults to `Asia/Beirut`). All calendar checks and week boundaries run in that zone
 * rather than the Node process's local OS timezone so hosted servers in UTC behave
 * identically to local development.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const formatters = new Map();

function getFormatter(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function zonedParts(epochMs, timeZone) {
  const parts = Object.create(null);
  for (const part of getFormatter(timeZone).formatToParts(new Date(epochMs))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts;
}

function zoneOffsetMs(epochMs, timeZone) {
  const { year, month, day, hour, minute, second } = zonedParts(epochMs, timeZone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(epochMs / 1000) * 1000;
}

function formatUtcCalendarDate(utcDate) {
  const year = String(utcDate.getUTCFullYear()).padStart(4, '0');
  const month = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Verify that `value` is a real YYYY-MM-DD calendar date (rejecting e.g. 2026-02-30).
 */
export function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    !Number.isNaN(candidate.valueOf()) &&
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() + 1 === month &&
    candidate.getUTCDate() === day
  );
}

/**
 * Verify that `value` is a 24-hour HH:mm wall time from 00:00 to 23:59.
 */
export function isValidWallTime(value) {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/**
 * Convert a campus wall-clock `date` and `time` in `timeZone` into a UTC ISO-8601 string.
 * Two offset passes handle daylight-saving transitions accurately without external libraries.
 */
export function wallTimeToUtcIso(date, time, timeZone = 'Asia/Beirut') {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const firstGuess = wallAsUtc - zoneOffsetMs(wallAsUtc, timeZone);
  const refined = wallAsUtc - zoneOffsetMs(firstGuess, timeZone);
  return new Date(refined).toISOString();
}

/**
 * Return today's YYYY-MM-DD calendar string in the configured campus timezone.
 */
export function campusToday(now = new Date(), timeZone = 'Asia/Beirut') {
  const { year, month, day } = zonedParts(now.getTime(), timeZone);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Shift a YYYY-MM-DD date string by a signed integer number of calendar days.
 */
export function addCalendarDays(dateString, days) {
  const [year, month, day] = dateString.split('-').map(Number);
  return formatUtcCalendarDate(new Date(Date.UTC(year, month - 1, day + days)));
}

/**
 * Compute Monday (inclusive) through next Monday (exclusive) in the campus timezone,
 * matching Phase 1's `weekRange` semantics (`event_date >= start AND event_date < end`).
 */
export function campusWeekRange(now = new Date(), timeZone = 'Asia/Beirut') {
  const today = campusToday(now, timeZone);
  const [year, month, day] = today.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  const start = addCalendarDays(today, -daysSinceMonday);
  const end = addCalendarDays(start, 7);
  return { start, end };
}

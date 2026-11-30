import { apiRequest } from './api.js';

/**
 * Shared frontend API helpers for Event List, Event Details, RSVPs, and event mutations.
 *
 * Keeps URL query construction, guest fallback on expired tokens, and write payloads
 * in one pure module so views stay readable and Mohammad can reuse the mutation helpers
 * directly in `EventForm` and `Dashboard` during the Round 2 release integration.
 */

export const EVENT_FILTER_KEYS = ['q', 'club', 'category', 'period', 'date'];

/**
 * Extract active filter values from `URLSearchParams` or a plain filter object.
 */
export function readEventFilters(source) {
  const filters = {};
  if (!source) return filters;
  const read = typeof source.get === 'function' ? (key) => source.get(key) : (key) => source[key];

  for (const key of EVENT_FILTER_KEYS) {
    const value = read(key);
    if (typeof value === 'string' && value.length > 0) {
      filters[key] = value;
    }
  }
  return filters;
}

/**
 * Build the `/events` request path from active search, club, category, period, date, or `mine` filters.
 */
export function buildEventsPath(filters = {}) {
  const params = new URLSearchParams();
  for (const key of EVENT_FILTER_KEYS) {
    const value = filters[key];
    if (typeof value === 'string' && value.trim()) {
      params.set(key, key === 'q' ? value.trim() : value);
    }
  }
  if (filters.mine) params.set('mine', 'true');
  const query = params.toString();
  return query ? `/events?${query}` : '/events';
}

/**
 * Detect whether a failed fetch was intentionally cancelled by an `AbortController`.
 */
export function isAbortError(error, signal) {
  return Boolean(signal?.aborted || error?.name === 'AbortError');
}

/**
 * Read a public endpoint using the session-aware `request` client when available.
 * If a saved token just expired (401), `session.request` clears the stale credentials
 * and we fall back to an anonymous read so public event pages still load cleanly.
 */
export async function readPublicResource(
  path,
  { request = apiRequest, fallbackRequest = apiRequest, signal } = {},
) {
  try {
    return await request(path, { signal });
  } catch (error) {
    if (error?.status === 401 && request !== fallbackRequest && !signal?.aborted) {
      return fallbackRequest(path, { signal });
    }
    throw error;
  }
}

/**
 * Load filtered events for the Event List page, fetching clubs only when not yet cached
 * so typing in the search bar does not re-request `/clubs` on every change.
 */
export async function fetchEventsCatalog(
  filters,
  { request = apiRequest, fallbackRequest = apiRequest, clubs = null, signal } = {},
) {
  const eventsPromise = readPublicResource(buildEventsPath(filters), {
    request,
    fallbackRequest,
    signal,
  });
  const clubsPromise = clubs
    ? Promise.resolve({ items: clubs })
    : fallbackRequest('/clubs', { signal });

  const [eventsData, clubsData] = await Promise.all([eventsPromise, clubsPromise]);
  return {
    events: eventsData.items,
    clubs: clubsData.items,
  };
}

/**
 * Load a single event with its authoritative `rsvpCount`, `viewerHasRsvp`, and
 * `viewerCanManage` flags alongside its host club and up to three related events.
 */
export async function fetchEventDetailView(
  eventId,
  { request = apiRequest, fallbackRequest = apiRequest, signal } = {},
) {
  const encodedId = encodeURIComponent(eventId);
  const [event, clubsData, eventsData] = await Promise.all([
    readPublicResource(`/events/${encodedId}`, { request, fallbackRequest, signal }),
    fallbackRequest('/clubs', { signal }),
    fallbackRequest('/events', { signal }),
  ]);

  const clubs = clubsData.items;
  const club = clubs.find((item) => item.id === event.clubId) ?? null;
  const related = eventsData.items
    .filter(
      (item) =>
        item.id !== event.id && (item.clubId === event.clubId || item.category === event.category),
    )
    .slice(0, 3);

  return { event, club, clubs, related };
}

/**
 * Reserve a spot at `eventId` for the signed-in student via Bleik's RSVP endpoint.
 */
export function joinEventRsvp(request, eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/rsvps`, { method: 'POST' });
}

/**
 * Cancel the signed-in student's RSVP for `eventId`.
 */
export function cancelEventRsvp(request, eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/rsvps/me`, { method: 'DELETE' });
}

/**
 * Convert form values into the `/api/events` JSON request contract, splitting newline-delimited
 * preparation notes into a clean string array when passed from a `<textarea>`.
 */
export function normalizeEventPayload(values = {}) {
  const rawBring = values.bring;
  const bring = Array.isArray(rawBring)
    ? rawBring.map((line) => String(line ?? '').trim()).filter(Boolean)
    : String(rawBring ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

  return {
    title: String(values.title ?? '').trim(),
    summary: String(values.summary ?? '').trim(),
    description: String(values.description ?? '').trim(),
    clubId: String(values.clubId ?? '').trim(),
    category: String(values.category ?? '').trim(),
    location: String(values.location ?? '').trim(),
    date: String(values.date ?? '').trim(),
    time: String(values.time ?? '').trim(),
    capacity: Number(values.capacity),
    bring,
  };
}

/**
 * Shared event mutation helpers exposed for `EventDetails` deletion and for Mohammad's
 * Round 2 `EventForm` / `Dashboard` integration.
 */
export function createEventRecord(request, values) {
  return request('/events', { method: 'POST', body: normalizeEventPayload(values) });
}

export function updateEventRecord(request, eventId, values) {
  return request(`/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: normalizeEventPayload(values),
  });
}

export function deleteEventRecord(request, eventId) {
  return request(`/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
}

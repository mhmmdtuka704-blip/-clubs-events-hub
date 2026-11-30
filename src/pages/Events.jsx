import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { categories } from '../data/seed.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  EVENT_FILTER_KEYS,
  fetchEventsCatalog,
  isAbortError,
  readEventFilters,
} from '../lib/eventApi.js';
import EventCard from '../components/EventCard.jsx';
import EventViewStatus from '../components/EventViewStatus.jsx';
import Icon from '../components/Icon.jsx';

/**
 * Campus Event List view (`/events`).
 *
 * Keeps search and filter controls synchronized with URL query parameters (`q`, `club`,
 * `category`, `period`, `date`) so direct links, refreshes, and browser back navigation
 * restore the exact filter state. Cancels superseded requests via `AbortController`.
 */
export default function Events() {
  const { request, status: authStatus, token } = useAuth();
  const [params, setParams] = useSearchParams();
  const [events, setEvents] = useState(null);
  const [clubs, setClubs] = useState([]);
  const [isFetching, setIsFetching] = useState(true);
  const [error, setError] = useState(null);
  const [revision, setRevision] = useState(0);
  const clubsCacheRef = useRef(null);

  const filters = useMemo(() => readEventFilters(params), [params]);
  const filterKey = params.toString();
  const hasFilters = EVENT_FILTER_KEYS.some((key) => Boolean(params.get(key)));

  // Restore the page title once the view mounts (matching Home and ClubDetails).
  useEffect(() => {
    document.title = 'Make room for something new. | Campus';
  }, []);

  // Re-query PostgreSQL whenever URL filters, session token, or manual retry changes.
  useEffect(() => {
    if (authStatus === 'loading') return undefined;

    const controller = new AbortController();
    setIsFetching(true);
    setError(null);

    fetchEventsCatalog(readEventFilters(new URLSearchParams(filterKey)), {
      request,
      clubs: clubsCacheRef.current,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        clubsCacheRef.current = result.clubs;
        setClubs(result.clubs);
        setEvents(result.events);
        setIsFetching(false);
      })
      .catch((problem) => {
        if (isAbortError(problem, controller.signal)) return;
        setError(problem);
        setIsFetching(false);
      });

    return () => controller.abort();
  }, [authStatus, filterKey, request, revision, token]);

  // Refresh clubs and events when returning focus to a long-lived tab.
  useEffect(() => {
    const onFocus = () => {
      clubsCacheRef.current = null;
      setRevision((value) => value + 1);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const clubsById = useMemo(() => new Map(clubs.map((club) => [club.id, club])), [clubs]);

  const updateFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const clearFilters = () => setParams({});
  const reload = () => {
    clubsCacheRef.current = null;
    setRevision((value) => value + 1);
  };

  const results = events ?? [];
  const initialLoading = events === null && !error;

  return (
    <div className="campus-container page-shell">
      <div className="page-intro">
        <p className="eyebrow">THE CAMPUS CALENDAR</p>
        <h1>
          Make room for <span className="serif-word">something new.</span>
        </h1>
        <p>Workshops, conversations and a few good reasons to get out there.</p>
      </div>

      <div className="filter-panel p-[17px] md:p-[22px]">
        <div className="filter-search">
          <Icon name="search" />
          <label className="sr-only" htmlFor="event-search">
            Search events
          </label>
          <input
            id="event-search"
            placeholder="Search events, interests or places"
            value={filters.q || ''}
            onChange={(e) => updateFilter('q', e.target.value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="field-label">
            Club
            <select
              value={filters.club || ''}
              onChange={(e) => updateFilter('club', e.target.value)}
            >
              <option value="">All clubs</option>
              {clubs.map((club) => (
                <option key={club.id} value={club.id}>
                  {club.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Category
            <select
              value={filters.category || ''}
              onChange={(e) => updateFilter('category', e.target.value)}
            >
              <option value="">All interests</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            When
            <select
              value={filters.period || ''}
              onChange={(e) => updateFilter('period', e.target.value)}
            >
              <option value="">Any time</option>
              <option value="today">Today</option>
              <option value="week">This week</option>
            </select>
          </label>
          <label className="field-label">
            Specific date
            <input
              type="date"
              value={filters.date || ''}
              onChange={(e) => updateFilter('date', e.target.value)}
            />
          </label>
        </div>
      </div>

      <div className="results-toolbar">
        <p role="status" aria-live="polite">
          {initialLoading ? (
            'Loading campus events…'
          ) : error ? (
            'Unable to load matching events'
          ) : (
            <>
              <strong>{results.length}</strong> {results.length === 1 ? 'event' : 'events'}{' '}
              {hasFilters
                ? `${results.length === 1 ? 'matches' : 'match'} your filters`
                : 'to explore'}
              {isFetching && (
                <span className="ml-2 text-xs font-normal text-(--muted)">Updating…</span>
              )}
            </>
          )}
        </p>
        {hasFilters ? (
          <button className="text-link" type="button" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear filters
          </button>
        ) : (
          <span className="muted">Soonest first</span>
        )}
      </div>

      {error ? (
        <EventViewStatus
          error={error}
          onRetry={reload}
          errorTitle="Events could not be loaded"
          shell={false}
        />
      ) : initialLoading ? (
        <EventViewStatus loadingLabel="Loading campus events…" shell={false} />
      ) : results.length ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {results.map((event) => (
            <EventCard key={event.id} event={event} club={clubsById.get(event.clubId)} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Icon name="search" size={32} />
          <h2>No events found</h2>
          <p>Try another search or clear a filter to discover more events.</p>
          {hasFilters && (
            <button className="button" type="button" onClick={clearFilters}>
              Reset all filters
            </button>
          )}
        </div>
      )}

      <Link to="/" className="text-link mt-10">
        <Icon name="back" size={16} />
        Back to Discover
      </Link>
    </div>
  );
}

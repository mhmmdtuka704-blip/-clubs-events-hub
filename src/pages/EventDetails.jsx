import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  cancelEventRsvp,
  deleteEventRecord,
  fetchEventDetailView,
  isAbortError,
  joinEventRsvp,
  readPublicResource,
} from '../lib/eventApi.js';
import { categoryKey, displayDate, displayTime } from '../lib/events.js';
import { eventHasStarted } from '../lib/model.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import EventCard, { EventArtwork } from '../components/EventCard.jsx';
import EventViewStatus from '../components/EventViewStatus.jsx';
import Icon from '../components/Icon.jsx';
import { NotFound } from './StatusPages.jsx';

/**
 * Campus Event Details view (`/events/:eventId`).
 *
 * Reads the authoritative event record (`rsvpCount`, `viewerHasRsvp`, `viewerCanManage`,
 * `startsAt`), host club profile, and related events from PostgreSQL. Connects RSVP join
 * and cancellation to Bleik's endpoints and restricts management controls to the creator.
 */
export default function EventDetails({ onEventDeleted }) {
  const { eventId } = useParams();
  const { user, request, status: authStatus, token } = useAuth();
  const { notify } = useApp();
  const navigate = useNavigate();

  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [rsvpPending, setRsvpPending] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [actionError, setActionError] = useState('');

  // Reset per-event transient UI flags whenever the route parameter changes.
  useEffect(() => {
    setConfirmingDelete(false);
    setActionError('');
  }, [eventId]);

  // Load the event, host club, and related recommendations; abort if superseded.
  useEffect(() => {
    if (authStatus === 'loading') return undefined;

    const controller = new AbortController();
    fetchEventDetailView(eventId, { request, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ eventId, data, error: null });
        }
      })
      .catch((error) => {
        if (isAbortError(error, controller.signal)) return;
        setState((previous) => ({
          eventId,
          data: error?.status === 404 ? null : previous?.eventId === eventId ? previous.data : null,
          error,
        }));
      });

    return () => controller.abort();
  }, [authStatus, eventId, request, revision, token]);

  // Keep seat counts and viewer RSVP state fresh when returning focus to the tab.
  useEffect(() => {
    const onFocus = () => setRevision((value) => value + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const current = state?.eventId === eventId ? state : null;
  const eventTitle = current?.data?.event?.title;

  useEffect(() => {
    if (eventTitle) document.title = `${eventTitle} | Campus`;
  }, [eventTitle]);

  const clubsById = useMemo(
    () => new Map((current?.data?.clubs ?? []).map((item) => [item.id, item])),
    [current?.data?.clubs],
  );

  if (current?.error?.code === 'EVENT_NOT_FOUND' || current?.error?.status === 404) {
    return <NotFound entity="event" />;
  }

  const reload = () => setRevision((value) => value + 1);

  if (!current?.data) {
    return (
      <EventViewStatus
        error={current?.error}
        onRetry={reload}
        loadingLabel="Loading event details…"
        errorTitle="Event details could not be loaded"
      />
    );
  }

  const { event, club, related } = current.data;
  const attendeeCount = event.rsvpCount;
  const hasRsvp = Boolean(user && event.viewerHasRsvp);
  const canManage = Boolean(user && event.viewerCanManage);
  const started = event.startsAt
    ? Date.parse(event.startsAt) <= Date.now()
    : eventHasStarted(event);
  const full = attendeeCount >= event.capacity;

  // Refresh the authoritative event record from `/api/events/:id` after RSVP writes or conflicts.
  async function refreshEventRecord() {
    try {
      const latest = await readPublicResource(`/events/${encodeURIComponent(event.id)}`, {
        request,
      });
      setState((previous) =>
        previous?.eventId === eventId && previous.data
          ? { ...previous, data: { ...previous.data, event: latest }, error: null }
          : previous,
      );
    } catch (refreshError) {
      if (refreshError?.status === 404) {
        setState({ eventId, data: null, error: refreshError });
      }
    }
  }

  async function changeRsvp() {
    if (rsvpPending || deletePending) return;
    const cancelling = hasRsvp;
    setRsvpPending(true);
    setActionError('');

    try {
      if (cancelling) await cancelEventRsvp(request, event.id);
      else await joinEventRsvp(request, event.id);

      await refreshEventRecord();
      notify(
        cancelling ? 'Your RSVP has been cancelled.' : 'You’re on the list. See you there!',
        'success',
      );
    } catch (problem) {
      if (problem?.status === 404 || problem?.code === 'EVENT_NOT_FOUND') {
        setState({ eventId, data: null, error: problem });
        return;
      }
      if (problem?.status === 409) {
        await refreshEventRecord();
      }
      const message =
        problem?.status === 401
          ? 'Your session has ended. Please log in to RSVP.'
          : problem?.message || 'Could not update your RSVP right now.';
      setActionError(message);
      notify(message, 'error');
    } finally {
      setRsvpPending(false);
    }
  }

  async function removeEvent() {
    if (deletePending) return;
    setConfirmingDelete(false);
    setDeletePending(true);
    setActionError('');

    try {
      await deleteEventRecord(request, event.id);
      onEventDeleted?.(event.id);
      notify('The event and its RSVPs have been removed.', 'success');
      navigate('/dashboard');
    } catch (problem) {
      const message = problem?.message || 'Could not delete this event right now.';
      setActionError(message);
      notify(message, 'error');
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="campus-container page-shell">
      <Link className="text-link breadcrumb" to="/events">
        <Icon name="back" size={16} />
        All events
      </Link>

      <div className="detail-layout grid gap-8 lg:grid-cols-[1.65fr_1fr]">
        <div>
          <EventArtwork event={event} className="h-[260px] rounded-xl md:h-[350px]" />
          <div className="detail-title">
            <span className={`category-pill art-${categoryKey(event.category)}`}>
              {event.category}
            </span>
            <h1 className="text-[35px] md:text-[clamp(32px,3.7vw,45px)]">{event.title}</h1>
            <p>{event.summary}</p>
          </div>

          <section className="prose-section">
            <h2>About this event</h2>
            <p>{event.description}</p>
            {event.bring.length > 0 && (
              <details className="event-details-disclosure">
                <summary>What to know before you go</summary>
                <ul>
                  {event.bring.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          {club && (
            <section className="host-section">
              <p className="eyebrow">BROUGHT TO YOU BY</p>
              <Link className="club-tile club-tile-layout" to={`/clubs/${club.id}`}>
                <span className={`club-avatar art-${categoryKey(club.category)}`}>
                  {club.initials}
                </span>
                <div>
                  <h3>{club.name}</h3>
                  <p>{club.tagline}</p>
                </div>
                <Icon name="arrow" />
              </Link>
            </section>
          )}
        </div>

        <aside className="event-booking self-start md:sticky md:top-[25px]">
          <p className="eyebrow">THE DETAILS</p>
          <h2>{started ? 'A campus moment.' : 'We’ll see you there.'}</h2>
          <dl>
            <div>
              <Icon name="calendar" />
              <dt>Date</dt>
              <dd>{displayDate(event.date, { weekday: 'long', month: 'long', day: 'numeric' })}</dd>
            </div>
            <div>
              <Icon name="clock" />
              <dt>Time</dt>
              <dd>{displayTime(event.time)}</dd>
            </div>
            <div>
              <Icon name="pin" />
              <dt>Location</dt>
              <dd>{event.location}</dd>
            </div>
            <div>
              <Icon name="users" />
              <dt>Students going</dt>
              <dd>
                {attendeeCount} of {event.capacity} places
              </dd>
            </div>
          </dl>

          <div className="booking-price">
            <strong>Free</strong>
            <span>Open to campus students</span>
          </div>

          {actionError && (
            <p
              className="mb-3 rounded-lg border border-(--line) bg-(--soft) px-3.5 py-2.5 text-xs leading-relaxed text-(--ink)"
              role="alert"
            >
              {actionError}
            </p>
          )}

          {hasRsvp ? (
            <>
              <p className="rsvp-confirmed">
                <Icon name="check" size={18} />
                You’re going to this event
              </p>
              <button
                className="button button-outline w-full"
                type="button"
                disabled={rsvpPending}
                onClick={changeRsvp}
              >
                {rsvpPending ? 'Cancelling RSVP…' : 'Cancel RSVP'}
              </button>
              <Link className="text-link booking-hub" to="/dashboard">
                View in My hub <Icon name="arrow" size={16} />
              </Link>
            </>
          ) : started || full ? (
            <button className="button w-full" type="button" disabled>
              {started ? 'This event has started' : 'All places are filled'}
            </button>
          ) : user ? (
            <button
              className="button w-full"
              type="button"
              disabled={rsvpPending}
              onClick={changeRsvp}
            >
              {rsvpPending ? 'Saving RSVP…' : 'RSVP to this event'}
              {!rsvpPending && <Icon name="arrow" size={18} />}
            </button>
          ) : (
            <Link
              className="button w-full"
              to={`/login?returnTo=${encodeURIComponent(`/events/${event.id}`)}`}
            >
              Log in to RSVP <Icon name="arrow" size={18} />
            </Link>
          )}

          <p className="booking-note">
            {started
              ? 'Explore the calendar for more upcoming events.'
              : hasRsvp
                ? 'Plans changed? You can cancel your RSVP above.'
                : full
                  ? 'Check back later in case a spot opens up.'
                  : `${Math.max(0, event.capacity - attendeeCount)} ${event.capacity - attendeeCount === 1 ? 'place' : 'places'} available. Join the conversation.`}
          </p>

          {canManage && (
            <div className="owner-actions">
              <p className="eyebrow">YOU’RE HOSTING THIS EVENT</p>
              <Link className="button button-outline w-full" to={`/events/${event.id}/edit`}>
                Edit event
              </Link>
              <button
                className="text-link danger-text"
                type="button"
                disabled={deletePending}
                onClick={() => setConfirmingDelete(true)}
              >
                {deletePending ? 'Deleting event…' : 'Delete event'}
              </button>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        title="Delete this event?"
        description={`“${event.title}” and all its RSVPs will be permanently removed.`}
        confirmLabel="Delete event"
        onConfirm={removeEvent}
        onClose={() => setConfirmingDelete(false)}
      />

      {related.length > 0 && (
        <section className="section-block">
          <div className="section-heading">
            <div>
              <p className="eyebrow">KEEP EXPLORING</p>
              <h2>You might also like</h2>
            </div>
          </div>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {related.map((item) => (
              <EventCard key={item.id} event={item} club={clubsById.get(item.clubId)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

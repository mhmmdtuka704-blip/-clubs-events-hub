import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { cancelEventRsvp, deleteEventRecord, isAbortError } from '../lib/eventApi.js';
import { categoryKey, displayDate, displayTime } from '../lib/events.js';
import { EventArtwork } from '../components/EventCard.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import EventViewStatus from '../components/EventViewStatus.jsx';
import Icon from '../components/Icon.jsx';

export default function Dashboard() {
  const { user, request, status: authStatus } = useAuth();
  const { notify } = useApp();
  const [tab, setTab] = useState('rsvps');
  const [deleting, setDeleting] = useState(null);
  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);
  const [actionError, setActionError] = useState('');
  const [pendingId, setPendingId] = useState(null);
  // Cancel stale reads when a mutation triggers a reload or the user leaves the dashboard.
  useEffect(() => {
    if (authStatus === 'loading') return undefined;
    const controller = new AbortController();
    Promise.all([
      request('/events?mine=true', { signal: controller.signal }),
      request('/users/me/rsvps', { signal: controller.signal }),
      request('/events', { signal: controller.signal }),
      request('/clubs', { signal: controller.signal }),
    ])
      .then(([created, rsvps, events, clubs]) => {
        if (!controller.signal.aborted)
          setState({
            created: created.items,
            rsvps: rsvps.items,
            events: events.items,
            clubs: clubs.items,
            error: null,
          });
      })
      .catch((error) => {
        if (!isAbortError(error, controller.signal))
          setState({ created: [], rsvps: [], events: [], clubs: [], error });
      });
    return () => controller.abort();
  }, [authStatus, request, revision]);
  const reload = () => setRevision((value) => value + 1);
  const rsvpEventIds = useMemo(() => new Set(state?.rsvps.map((rsvp) => rsvp.eventId)), [state]);
  const attending = useMemo(
    () => (state?.events ?? []).filter((event) => rsvpEventIds.has(event.id)),
    [state, rsvpEventIds],
  );
  const created = state?.created ?? [];
  const displayed = tab === 'rsvps' ? attending : created;
  const upcoming = attending.filter((event) => Date.parse(event.startsAt) > Date.now());
  const clubsById = useMemo(
    () => new Map((state?.clubs ?? []).map((club) => [club.id, club])),
    [state],
  );
  async function cancel(event) {
    if (pendingId) return;
    setPendingId(event.id);
    setActionError('');
    try {
      await cancelEventRsvp(request, event.id);
      notify('Your RSVP has been cancelled.');
      reload();
    } catch (problem) {
      const message = problem?.message ?? 'Could not cancel your RSVP right now.';
      setActionError(message);
      notify(message, 'error');
    } finally {
      setPendingId(null);
    }
  }
  async function remove() {
    if (!deleting || pendingId) return;
    setPendingId(deleting.id);
    setDeleting(null);
    setActionError('');
    try {
      await deleteEventRecord(request, deleting.id);
      notify('The event and its RSVPs have been removed.');
      reload();
    } catch (problem) {
      const message = problem?.message ?? 'Could not delete this event right now.';
      setActionError(message);
      notify(message, 'error');
    } finally {
      setPendingId(null);
    }
  }
  // The selected tab and keyboard focus move together for arrow keys, Home, and End.
  function tabKey(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 'rsvps'
        : event.key === 'End'
          ? 'created'
          : tab === 'rsvps'
            ? 'created'
            : 'rsvps';
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }
  if (!state) return <EventViewStatus loadingLabel="Loading your campus hub…" />;
  if (state.error)
    return (
      <EventViewStatus
        error={state.error}
        onRetry={reload}
        errorTitle="Your campus hub could not be loaded"
      />
    );
  return (
    <div className="campus-container page-shell dashboard-shell">
      <div className="dashboard-heading mt-2 mb-[30px] flex flex-col items-start justify-between gap-5 md:flex-row md:items-center md:gap-[25px]">
        <div>
          <p className="eyebrow">YOUR CAMPUS, YOUR PLANS</p>
          <h1 className="text-[37px] md:text-[44px]">
            Hello, <span className="serif-word">{user.name.split(' ')[0]}.</span>
          </h1>
          <p>Here’s what’s on your campus calendar.</p>
        </div>
        <Link className="button" to="/events/new">
          <Icon name="plus" size={18} />
          Create an event
        </Link>
      </div>
      <div className="dashboard-stats grid gap-4 sm:grid-cols-3">
        <div className="dashboard-stat">
          <Icon name="calendar" />
          <strong className="dashboard-stat-value md:text-[34px]">{upcoming.length}</strong>
          <span className="dashboard-stat-label">Upcoming RSVPs</span>
        </div>
        <div className="dashboard-stat">
          <Icon name="users" />
          <strong className="dashboard-stat-value md:text-[34px]">{created.length}</strong>
          <span className="dashboard-stat-label">Events you’re hosting</span>
        </div>
        <div className="dashboard-stat">
          <Icon name="clock" />
          <strong className="dashboard-stat-value md:text-[27px]">
            {upcoming[0]
              ? displayDate(upcoming[0].date, { month: 'short', day: 'numeric' })
              : 'Make a plan'}
          </strong>
          <span className="dashboard-stat-label">
            {upcoming[0] ? 'Your next campus event' : 'Explore something new'}
          </span>
        </div>
      </div>
      <div
        className="dashboard-tabs mt-[29px] flex gap-[30px] md:mt-[37px]"
        role="tablist"
        aria-label="Your events"
      >
        <button
          id="tab-rsvps"
          role="tab"
          aria-selected={tab === 'rsvps'}
          aria-controls="hub-panel"
          tabIndex={tab === 'rsvps' ? 0 : -1}
          onKeyDown={tabKey}
          onClick={() => setTab('rsvps')}
        >
          My RSVPs <span>{attending.length}</span>
        </button>
        <button
          id="tab-created"
          role="tab"
          aria-selected={tab === 'created'}
          aria-controls="hub-panel"
          tabIndex={tab === 'created' ? 0 : -1}
          onKeyDown={tabKey}
          onClick={() => setTab('created')}
        >
          My events <span>{created.length}</span>
        </button>
      </div>
      {actionError && (
        <p className="form-alert" role="alert">
          {actionError}
        </p>
      )}
      <section id="hub-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {displayed.length ? (
          <div className="dashboard-list">
            {displayed.map((event) => {
              const club = clubsById.get(event.clubId);
              const started = Date.parse(event.startsAt) <= Date.now();
              return (
                <article
                  className="dashboard-event flex flex-wrap items-start gap-[15px] p-[15px] md:flex-nowrap md:items-center md:gap-6 md:p-[17px]"
                  key={event.id}
                >
                  <Link
                    className="dashboard-art block w-[90px] shrink-0 overflow-hidden rounded-[7px] md:w-[170px]"
                    to={`/events/${event.id}`}
                    aria-label={`View ${event.title}`}
                  >
                    <EventArtwork event={event} className="h-[100px] md:h-[132px]" />
                  </Link>
                  <div className="dashboard-event-info min-w-0 flex-1">
                    <span className={`category-pill art-${categoryKey(event.category)}`}>
                      {club?.name ?? event.category}
                    </span>
                    <h2 className="text-base leading-[1.4] md:text-[18px] md:leading-normal">
                      <Link to={`/events/${event.id}`}>{event.title}</Link>
                    </h2>
                    <p>
                      <Icon name="calendar" size={15} />
                      {displayDate(event.date)}
                      <span>·</span>
                      {displayTime(event.time)}
                    </p>
                    <p>
                      <Icon name="pin" size={15} />
                      {event.location}
                    </p>
                    {tab === 'created' && (
                      <p>
                        <Icon name="users" size={15} />
                        <span>
                          {event.rsvpCount} of {event.capacity} places booked
                        </span>
                      </p>
                    )}
                    {started && <small className="muted">This event has started.</small>}
                  </div>
                  <div className="dashboard-row-actions flex w-full shrink-0 items-center justify-end gap-[18px] border-t border-(--line) pt-3 md:w-auto md:flex-col md:gap-[13px] md:border-0 md:px-2.5 md:pt-0">
                    <Link className="button button-outline button-small" to={`/events/${event.id}`}>
                      View event
                    </Link>
                    {tab === 'created' ? (
                      <>
                        <Link className="text-link" to={`/events/${event.id}/edit`}>
                          Edit event
                        </Link>
                        <button
                          className="text-link danger-text"
                          aria-label={`Delete ${event.title}`}
                          disabled={pendingId === event.id}
                          onClick={() => setDeleting(event)}
                        >
                          Delete event
                        </button>
                      </>
                    ) : (
                      <button
                        className="text-link danger-text"
                        aria-label={`Cancel RSVP for ${event.title}`}
                        disabled={pendingId === event.id}
                        onClick={() => cancel(event)}
                      >
                        {pendingId === event.id ? 'Cancelling…' : 'Cancel RSVP'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty-state hub-empty">
            <Icon name={tab === 'rsvps' ? 'calendar' : 'plus'} size={34} />
            <h2>
              {tab === 'rsvps' ? 'Your next plan is waiting.' : 'Bring your first event to life.'}
            </h2>
            <p>
              {tab === 'rsvps'
                ? 'When you RSVP to an event, you’ll find it right here.'
                : 'Create an event and give your community something to look forward to.'}
            </p>
            <Link className="button" to={tab === 'rsvps' ? '/events' : '/events/new'}>
              {tab === 'rsvps' ? 'Explore events' : 'Create an event'}
              <Icon name="arrow" size={17} />
            </Link>
          </div>
        )}
      </section>
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this event?"
        description={
          deleting
            ? `“${deleting.title}” will be removed from the calendar, along with every RSVP. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete event"
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

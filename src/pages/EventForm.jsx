import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { categories } from '../data/seed.js';
import {
  createEventRecord,
  isAbortError,
  readPublicResource,
  updateEventRecord,
} from '../lib/eventApi.js';
import { localDate } from '../lib/events.js';
import FormField, { focusInvalid } from '../components/FormField.jsx';
import EventViewStatus from '../components/EventViewStatus.jsx';
import Icon from '../components/Icon.jsx';
import { NotFound } from './StatusPages.jsx';

const emptyValues = {
  title: '',
  summary: '',
  description: '',
  clubId: '',
  category: '',
  location: '',
  date: '',
  time: '',
  capacity: '30',
  bring: '',
};

function eventValues(event) {
  return {
    ...event,
    capacity: String(event.capacity),
    bring: Array.isArray(event.bring) ? event.bring.join('\n') : '',
  };
}

export default function EventForm() {
  const { eventId } = useParams();
  const { request, status: authStatus } = useAuth();
  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (authStatus === 'loading') return undefined;
    const controller = new AbortController();
    const eventRequest = eventId
      ? readPublicResource(`/events/${encodeURIComponent(eventId)}`, {
          request,
          signal: controller.signal,
        })
      : Promise.resolve(null);
    Promise.all([eventRequest, request('/clubs', { signal: controller.signal })])
      .then(([event, clubs]) => {
        if (!controller.signal.aborted) setState({ event, clubs: clubs.items, error: null });
      })
      .catch((error) => {
        if (!isAbortError(error, controller.signal)) setState({ event: null, clubs: [], error });
      });
    return () => controller.abort();
  }, [authStatus, eventId, request, revision]);

  if (state?.error?.status === 404 || state?.error?.code === 'EVENT_NOT_FOUND')
    return <NotFound entity="event" />;
  if (!state) return <EventViewStatus loadingLabel="Loading event editor…" />;
  if (state.error)
    return (
      <EventViewStatus
        error={state.error}
        onRetry={() => setRevision((value) => value + 1)}
        errorTitle="Event editor could not be loaded"
      />
    );
  if (state.event && !state.event.viewerCanManage) {
    return (
      <div className="campus-container page-shell">
        <div className="empty-state">
          <h1>This event belongs to another creator.</h1>
          <p>You can view the event or create one of your own.</p>
          <Link className="button" to={`/events/${state.event.id}`}>
            View event
          </Link>
        </div>
      </div>
    );
  }
  return (
    <EventEditor key={eventId || 'new'} event={state.event} clubs={state.clubs} request={request} />
  );
}

function EventEditor({ event, clubs, request }) {
  const { notify } = useApp();
  const navigate = useNavigate();
  const formRef = useRef(null);
  const [values, setValues] = useState(event ? eventValues(event) : emptyValues);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const rsvpCount = event?.rsvpCount ?? 0;
  const field = (name) => ({
    value: values[name],
    onChange: (change) => {
      setValues((previous) => ({ ...previous, [name]: change.target.value }));
      setErrors((previous) => ({ ...previous, [name]: undefined }));
      setError('');
    },
    error: errors[name],
  });
  async function submit(submitEvent) {
    submitEvent.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const saved = event
        ? await updateEventRecord(request, event.id, values)
        : await createEventRecord(request, values);
      notify(event ? 'Your event has been updated.' : 'Your event is on the campus calendar!');
      navigate(`/events/${saved.id}`);
    } catch (problem) {
      setErrors(problem?.fields ?? {});
      setError(problem?.message ?? 'Could not save this event right now.');
      focusInvalid(formRef.current);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="campus-container page-shell editor-shell">
      <Link className="text-link breadcrumb" to="/dashboard">
        <Icon name="back" size={16} />
        My hub
      </Link>
      <div className="page-intro">
        <p className="eyebrow">BRING PEOPLE TOGETHER</p>
        <h1>
          {event ? (
            'Give your plan an update.'
          ) : (
            <>
              Make something <span className="serif-word">happen.</span>
            </>
          )}
        </h1>
        <p>
          {event
            ? 'Keep your community up to date with the latest details.'
            : 'A workshop, a conversation or a new experience. Start with the details.'}
        </p>
      </div>
      <div className="editor-layout grid gap-7 lg:grid-cols-[1fr_280px]">
        <form
          className="editor-card px-[18px] py-[22px] md:p-[30px]"
          ref={formRef}
          onSubmit={submit}
          noValidate
        >
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          <section>
            <h2>The essentials</h2>
            <p className="section-helper">Required fields are marked with an asterisk.</p>
            <FormField
              name="title"
              label="Event title *"
              maxLength={100}
              placeholder="An idea people will want to be part of"
              required
              {...field('title')}
            />
            <FormField
              name="summary"
              label="Short summary *"
              maxLength={160}
              placeholder="Tell people what makes this event worth joining"
              hint={`${values.summary.length}/160 characters`}
              required
              {...field('summary')}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField
                name="clubId"
                label="Hosting club *"
                as="select"
                required
                {...field('clubId')}
              >
                <option value="">Select a club</option>
                {clubs.map((club) => (
                  <option key={club.id} value={club.id}>
                    {club.name}
                  </option>
                ))}
              </FormField>
              <FormField
                name="category"
                label="Category *"
                as="select"
                required
                {...field('category')}
              >
                <option value="">Select an interest</option>
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </FormField>
            </div>
            <FormField
              name="description"
              label="About the event *"
              as="textarea"
              rows={5}
              maxLength={4000}
              placeholder="What will happen, and who is this event for?"
              required
              {...field('description')}
            />
          </section>
          <section>
            <h2>When and where</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField
                name="date"
                label="Date *"
                type="date"
                min={localDate(new Date())}
                required
                {...field('date')}
              />
              <FormField name="time" label="Time *" type="time" required {...field('time')} />
            </div>
            <FormField
              name="location"
              label="Location *"
              maxLength={120}
              placeholder="Building, room or meeting point"
              required
              {...field('location')}
            />
            <FormField
              name="capacity"
              label="Student capacity *"
              type="number"
              min={Math.max(1, rsvpCount)}
              max={500}
              step={1}
              hint={
                rsvpCount > 0
                  ? `Minimum capacity is ${rsvpCount} based on current RSVPs.`
                  : undefined
              }
              required
              {...field('capacity')}
            />
          </section>
          <section>
            <h2>A little extra information</h2>
            <FormField
              name="bring"
              label="What should students know?"
              as="textarea"
              rows={3}
              maxLength={1700}
              hint="Optional. Add one note per line, up to 10 notes."
              placeholder={'Bring your laptop and charger\nNo experience needed'}
              {...field('bring')}
            />
          </section>
          <div className="editor-actions">
            <Link
              className="button button-outline"
              to={event ? `/events/${event.id}` : '/dashboard'}
            >
              Cancel
            </Link>
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Saving…' : event ? 'Save changes' : 'Publish event'}
              {!saving && <Icon name="arrow" size={17} />}
            </button>
          </div>
        </form>
        <aside className="editor-guide self-start md:sticky md:top-[25px]">
          <span className="guide-icon">
            <Icon name="calendar" size={25} />
          </span>
          <h2>A good invitation starts with clear details.</h2>
          <p>
            Choose a title people understand, describe what to expect and double-check the location
            and time.
          </p>
          <ul>
            <li>All campus events are free.</li>
            <li>Changes appear across the calendar.</li>
            <li>You can edit or delete your own events from My hub.</li>
          </ul>
        </aside>
      </div>
    </div>
  );
}


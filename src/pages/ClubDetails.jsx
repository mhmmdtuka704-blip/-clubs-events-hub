import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { categoryKey } from '../lib/events.js';
import { useClubView } from '../lib/useClubView.js';
import ClubManagement from '../components/ClubManagement.jsx';
import ClubViewStatus from '../components/ClubViewStatus.jsx';
import EventCard from '../components/EventCard.jsx';
import Icon from '../components/Icon.jsx';
import { NotFound } from './StatusPages.jsx';

export default function ClubDetails() {
  const { clubId } = useParams();
  const { data, error, reload } = useClubView(clubId);
  const name = data?.club.name;
  useEffect(() => {
    if (name) document.title = name + ' | Campus';
  }, [name]);
  if (error?.code === 'CLUB_NOT_FOUND') return <NotFound entity="club" />;
  if (!data) return <ClubViewStatus error={error} reload={reload} />;
  const { club, events } = data;
  const now = Date.now();
  const clubEvents = events.filter((event) => Date.parse(event.startsAt) > now);
  return (
    <div className="campus-container page-shell">
      {error && <ClubViewStatus error={error} reload={reload} />}
      <Link className="text-link breadcrumb" to="/#clubs">
        <Icon name="back" size={16} />
        Discover clubs
      </Link>
      <section
        className={`relative h-[170px] overflow-hidden rounded-[13px] p-[23px] md:h-[210px] md:p-[27px] art-${categoryKey(club.category)}`}
      >
        <span className="club-cover-pattern" aria-hidden="true" />
        <span className="eyebrow">STUDENT LED. OPEN TO YOU.</span>
        <span
          className="club-cover-letter right-[35px] text-[125px] md:right-[60px] md:text-[160px]"
          aria-hidden="true"
        >
          {club.initials}
        </span>
      </section>
      <div className="club-profile px-2 md:px-7">
        <span className={`club-avatar club-avatar-large art-${categoryKey(club.category)}`}>
          {club.initials}
        </span>
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow">{club.category}</p>
            <h1 className="text-[32px] md:text-[40px]">{club.name}</h1>
            <p>{club.tagline}</p>
          </div>
          <Link className="button button-outline" to={`/events?club=${club.id}`}>
            Explore club events <Icon name="arrow" size={17} />
          </Link>
        </div>
      </div>
      <div className="grid gap-10 md:grid-cols-[1.6fr_1fr] club-about">
        <section className="prose-section">
          <h2>A little about us</h2>
          <p>{club.description}</p>
        </section>
        <div className="club-facts text-[11px] md:text-xs [&_p_span]:max-md:[overflow-wrap:anywhere]">
          <p>
            <Icon name="users" />
            <strong>{club.members}</strong> community members
          </p>
          <p>
            <Icon name="calendar" />
            On campus since {club.founded}
          </p>
          <p>
            <Icon name="mail" />
            <span>{club.contact}</span>
          </p>
        </div>
      </div>
      <ClubManagement key={club.id} club={club} onUpdated={reload} />
      <section className="section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">COME ALONG</p>
            <h2>
              Upcoming club events<span className="count-badge">{clubEvents.length}</span>
            </h2>
          </div>
        </div>
        {clubEvents.length ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {clubEvents.map((event) => (
              <EventCard key={event.id} event={event} club={club} />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>More plans are on the way</h3>
            <p>Explore what other clubs are planning in the meantime.</p>
            <Link className="button" to="/events">
              Browse all events
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

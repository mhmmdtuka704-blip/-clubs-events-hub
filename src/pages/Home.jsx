import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { categoryKey, displayDate } from '../lib/events.js';
import { useClubView } from '../lib/useClubView.js';
import ClubManagement from '../components/ClubManagement.jsx';
import ClubViewStatus from '../components/ClubViewStatus.jsx';
import EventCard, { EventArtwork } from '../components/EventCard.jsx';
import Icon from '../components/Icon.jsx';

export default function Home() {
  const { data, error, reload } = useClubView();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [query, setQuery] = useState('');
  const ready = Boolean(data);
  useEffect(() => {
    if (!ready) return;
    document.title = 'Good company. Great experiences. | Campus';
    // The shared layout may have followed the anchor before the API supplied the section.
    if (hash === '#clubs') document.getElementById('clubs')?.scrollIntoView();
  }, [ready, hash]);
  if (!data) return <ClubViewStatus error={error} reload={reload} />;
  const { clubs, events, weekly: weekEvents } = data;
  const now = Date.now();
  const featured = events.find((event) => Date.parse(event.startsAt) > now);
  const clubsById = new Map(clubs.map((club) => [club.id, club]));
  const featuredClub = clubsById.get(featured?.clubId);
  return (
    <>
      {error && <ClubViewStatus error={error} reload={reload} />}
      <section className="campus-container hero grid items-center gap-10 pt-[38px] pb-[55px] md:pt-[72px] md:pb-[84px] lg:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="eyebrow">
            <span className="status-dot" /> A LITTLE MORE CAMPUS LIFE
          </p>
          <h1 className="my-4 text-[clamp(37px,9.5vw,58px)] tracking-[-1.8px] md:my-[22px] md:text-[clamp(40px,4.7vw,62px)] md:tracking-[-2px] wide:tracking-[-2.8px]">
            Good company.
            <br />
            Great <span className="serif-word">experiences.</span>
          </h1>
          <p className="hero-copy text-sm md:text-[15px]">
            Discover events, explore your interests and meet the people who make campus feel like
            your place.
          </p>
          <form
            className="hero-search"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/events${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
            }}
          >
            <Icon name="search" />
            <label className="sr-only" htmlFor="home-search">
              Search campus events
            </label>
            <input
              id="home-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What are you interested in?"
            />
            <button className="button" type="submit">
              Explore <Icon name="arrow" size={17} />
            </button>
          </form>
          <div className="hero-proof mt-5 flex items-center gap-[13px] md:mt-[27px]">
            <div className="avatar-stack" aria-hidden="true">
              <span>MT</span>
              <span>Z</span>
              <span>MB</span>
              <span>B</span>
            </div>
            <p>
              Find your people across <strong>{clubs.length} student clubs.</strong>
            </p>
          </div>
        </div>
        {featured && (
          <Link
            className="hero-feature mx-1 md:mx-0 md:rotate-[1.2deg]"
            to={`/events/${featured.id}`}
            aria-label={`Featured event: ${featured.title}`}
          >
            <div className="hero-feature-top">
              <span className="eyebrow">ON THE CAMPUS CALENDAR</span>
              <span className="round-arrow">
                <Icon name="arrow" />
              </span>
            </div>
            <EventArtwork event={featured} className="h-[220px] wide:h-[225px]" />
            <div className="hero-feature-bottom">
              <div>
                <p>{featuredClub?.name}</p>
                <h2>{featured.title}</h2>
              </div>
              <span className="feature-date">
                <strong>{displayDate(featured.date, { day: '2-digit' })}</strong>
                {displayDate(featured.date, { month: 'short' })}
              </span>
            </div>
            <div className="floating-note right-[5px] md:-right-[11px]">
              <span className="note-star">✳</span> Something new starts here.
            </div>
          </Link>
        )}
      </section>
      <section className="category-strip py-[17px] md:py-5">
        <div className="campus-container flex flex-wrap items-center gap-x-[22px] gap-y-[15px] md:justify-between md:gap-x-7 md:gap-y-3">
          <span className="eyebrow w-full md:w-auto">MAKE TIME FOR</span>
          {['Technology', 'Arts & Culture', 'Outdoors', 'Music', 'Community'].map((category) => (
            <Link
              className="inline-flex items-center gap-[9px] text-[10px] md:text-xs"
              key={category}
              to={`/events?category=${encodeURIComponent(category)}`}
            >
              <span className={`category-dot art-${categoryKey(category)}`} />
              {category}
              <Icon name="arrow" size={14} />
            </Link>
          ))}
        </div>
      </section>
      <section className="campus-container section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">YOUR NEXT PLAN</p>
            <h2>
              Happening this week<span className="count-badge">{weekEvents.length}</span>
            </h2>
          </div>
          <Link className="text-link weekly-link" to="/events?period=week">
            See this week <Icon name="arrow" size={17} />
          </Link>
        </div>
        {weekEvents.length ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {weekEvents.slice(0, 3).map((event) => (
              <EventCard key={event.id} event={event} club={clubsById.get(event.clubId)} />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <Icon name="calendar" size={30} />
            <h3>A quieter week on campus</h3>
            <p>There are more events coming up. Find your next plan in the full calendar.</p>
            <Link className="button" to="/events">
              Browse upcoming events
            </Link>
          </div>
        )}
      </section>
      <section id="clubs" className="campus-container section-block clubs-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">FIND YOUR COMMUNITY</p>
            <h2>There’s a club for that.</h2>
          </div>
          <span className="muted hidden md:inline">Different interests. Shared experiences.</span>
        </div>
        <ClubManagement />
        {!clubs.length && <p className="empty-state">No clubs have been created yet.</p>}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {clubs.map((club) => (
            <Link to={`/clubs/${club.id}`} className="club-tile club-tile-layout" key={club.id}>
              <span className={`club-avatar art-${categoryKey(club.category)}`}>
                {club.initials}
              </span>
              <div>
                <h3>{club.name}</h3>
                <p>{club.category}</p>
              </div>
              <Icon name="arrow" size={18} />
            </Link>
          ))}
        </div>
      </section>
      <section className="campus-container community-banner mb-[35px] flex flex-col items-start justify-between gap-[25px] p-7 md:mb-[65px] md:flex-row md:items-center md:p-10">
        <div>
          <p className="eyebrow">A SPACE FOR YOU</p>
          <h2 className="text-[31px] md:text-[34px]">
            The next connection
            <br />
            could be a click away.
          </h2>
          <p>Join the clubs and experiences that feel like you.</p>
        </div>
        <Link className="button button-light" to="/events">
          Find your next event <Icon name="arrow" />
        </Link>
        <span className="banner-shape" aria-hidden="true" />
      </section>
    </>
  );
}

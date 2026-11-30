import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import Icon from './Icon.jsx';

export default function Layout() {
  const { theme, toggleTheme, currentUser, notify, notice, dismissNotice } = useApp();
  const { logout: endSession } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const previousPath = useRef(location.pathname);
  useEffect(() => {
    setMenuOpen(false);
    const anchor = location.hash ? document.getElementById(location.hash.slice(1)) : null;
    if (anchor) anchor.scrollIntoView({ behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
    // Focus the main landmark after navigation so keyboard users start at the new page.
    if (previousPath.current !== location.pathname)
      document.getElementById('main')?.focus({ preventScroll: true });
    previousPath.current = location.pathname;
    const heading = document.querySelector('main h1')?.innerText?.replace(/\s+/g, ' ').trim();
    document.title = heading ? `${heading} | Campus` : 'Clubs & Events Hub';
  }, [location.pathname, location.hash]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);
  const logout = () => {
    endSession();
    setMenuOpen(false);
    notify('You have been logged out.');
    navigate('/');
  };
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to main content
      </a>
      <header className="border-b border-(--line) bg-(--bg)">
        <div className="campus-container flex min-h-20 items-center justify-between gap-2.5 md:min-h-[100px] md:gap-7">
          <Link
            to="/"
            className="brand flex items-center gap-2 text-[24px] roomy:gap-[11px] roomy:text-[27px] md:text-[30px]"
            aria-label="Clubs and Events Hub home"
          >
            <span className="brand-symbol grid size-6 grid-cols-2 gap-[3px] roomy:size-[27px] md:size-[31px]">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              campus<span className="brand-dot">.</span>
              <small className="mt-[7px] block text-[6px] tracking-[1.2px] roomy:text-[7px] roomy:tracking-[1.35px] md:text-[8px]">
                CLUBS & EVENTS HUB
              </small>
            </span>
          </Link>
          <nav
            className="desktop-nav hidden items-center gap-[22px] text-[13px] font-semibold md:flex wide:gap-8"
            aria-label="Main navigation"
          >
            <NavLink to="/" end>
              Discover
            </NavLink>
            <NavLink to="/events">All events</NavLink>
            <NavLink to="/dashboard">My hub</NavLink>
          </nav>
          <div
            className={`flex items-center text-[13px] font-semibold md:gap-[11px] wide:gap-5 ${currentUser ? 'signed-in-actions gap-[3px] roomy:gap-[5px]' : 'gap-px'}`}
          >
            <button
              className="icon-button"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              onClick={toggleTheme}
            >
              <Icon name={theme === 'light' ? 'moon' : 'sun'} />
            </button>
            {currentUser ? (
              <>
                <Link to="/dashboard" className="inline-flex max-w-[170px] items-center gap-2">
                  <span className="grid size-[27px] shrink-0 place-items-center rounded-full bg-(--soft) text-[10px] font-bold text-(--ink) md:size-[31px]">
                    {currentUser.name
                      .split(' ')
                      .map((part) => part[0])
                      .join('')
                      .slice(0, 2)}
                  </span>
                  <span className="hidden truncate md:inline">
                    {currentUser.name.split(' ')[0]}
                  </span>
                </Link>
                <button
                  className="logout-button px-[3px] py-2 text-[10px] whitespace-nowrap md:px-0 md:text-xs"
                  onClick={logout}
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="hidden md:inline">
                  Log in
                </Link>
                <Link to="/register" className="button button-small nav-join">
                  Join the community <Icon name="arrow" size={16} />
                </Link>
              </>
            )}
            <button
              className="icon-button nav-toggle"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Icon name={menuOpen ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav
            id="mobile-nav"
            className="mobile-nav campus-container flex flex-col gap-[3px] pb-3.5 md:hidden"
            aria-label="Mobile navigation"
          >
            <NavLink to="/" end>
              Discover
            </NavLink>
            <NavLink to="/events">All events</NavLink>
            <NavLink to="/dashboard">My hub</NavLink>
            {currentUser ? (
              <NavLink to="/events/new">Create an event</NavLink>
            ) : (
              <>
                <NavLink to="/login">Log in</NavLink>
                <NavLink to="/register">Join the community</NavLink>
              </>
            )}
          </nav>
        )}
      </header>
      <main id="main" tabIndex="-1">
        <Outlet />
      </main>
      {notice && (
        <div
          className={`toast toast-${notice.tone} fixed right-[18px] bottom-[18px] z-50 flex max-w-[min(470px,calc(100vw-36px))] items-center gap-3 py-[11px] pr-3 pl-[18px] md:right-6 md:bottom-6`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          <Icon name={notice.tone === 'error' ? 'close' : 'check'} size={20} />
          <p>{notice.message}</p>
          <button className="icon-button" onClick={dismissNotice} aria-label="Dismiss notification">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      <footer className="border-t border-(--line) py-[25px] md:py-7">
        <div className="campus-container flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <Link to="/" className="footer-brand">
            campus<span>.</span>
          </Link>
          <p className="text-[10px] text-(--muted)">
            A place for your interests. A community to share them.
          </p>
          <span className="text-[10px] text-(--muted)">Async Await · CSC443</span>
        </div>
      </footer>
    </>
  );
}

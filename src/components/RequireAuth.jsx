import { useRef } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext.jsx';

// The page is not rendered until the session is known, so a reload on a protected route does
// not bounce a signed-in user to the login page while /users/me is still loading.
export default function RequireAuth({ children }) {
  const { status, reason, retry } = useAuth();
  const location = useLocation();
  // Remembers that this page was showing while signed in, so leaving on purpose (below) can be
  // told apart from arriving at a protected page while signed out.
  const wasShowing = useRef(false);

  if (status === 'authenticated') {
    wasShowing.current = true;
    return children;
  }

  if (status === 'loading')
    return (
      <div className="campus-container py-[60px]" role="status" aria-live="polite">
        <p className="text-[var(--muted)]">Checking your session…</p>
      </div>
    );

  if (status === 'unavailable')
    return (
      <div className="campus-container py-[60px]" role="alert">
        <h1 className="text-[28px]">We can’t check your session right now</h1>
        <p className="mt-2 text-[var(--muted)]">
          The server could not be reached. Your login is saved on this device, so try again in a
          moment.
        </p>
        <button type="button" className="button mt-5" onClick={retry}>
          Try again
        </button>
      </div>
    );

  // After logging out or deleting the account here, the user chose to leave, so they go home
  // rather than to a login page for the page they just left. An expired session still goes to
  // the login page and returns to this page afterwards.
  if (wasShowing.current && (reason === 'signed-out' || reason === 'deleted'))
    return <Navigate to="/" replace />;

  return (
    <Navigate
      to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
      replace
    />
  );
}

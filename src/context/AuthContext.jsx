import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { apiRequest } from '../lib/api.js';
import { createSession, SESSION_STORAGE_KEY } from '../lib/session.js';

const AuthContext = createContext(null);

// Reading window.localStorage can throw (blocked site data), so it is guarded here once.
function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Provides the signed-in user and the actions around them. Mount it once, above every
 * component that calls `useAuth()`.
 *
 * @param {{ session?: ReturnType<typeof createSession>, children: import('react').ReactNode }} props
 *   `session` is only for tests; the app uses the default session on the shared API client.
 */
export function AuthProvider({ session: injected, children }) {
  const [session] = useState(
    () => injected ?? createSession({ request: apiRequest, storage: browserStorage() }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  useEffect(() => {
    session.bootstrap();
    // Signing in, out or expiring in another tab changes the stored token; follow it.
    const onStorage = (event) => {
      if (event.key === null || event.key === SESSION_STORAGE_KEY) session.syncFromStorage();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [session]);

  const value = useMemo(
    () => ({
      status: state.status,
      user: state.user,
      token: state.token,
      reason: state.reason,
      isLoading: state.status === 'loading',
      isAuthenticated: state.status === 'authenticated',
      register: session.register,
      login: session.login,
      logout: session.logout,
      updateProfile: session.updateProfile,
      deleteAccount: session.deleteAccount,
      retry: session.retry,
      request: session.request,
    }),
    [session, state],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * The session for any component.
 *
 * - `status`: 'loading' | 'authenticated' | 'anonymous' | 'unavailable'
 * - `user`: `{ id, name, email }` while authenticated, otherwise null
 * - `token`: the bearer token, for features that call the API themselves
 * - `reason`: why an anonymous session ended: 'expired' | 'signed-out' | 'deleted' | null
 * - `register(values)`, `login({ email, password })`, `logout()`
 * - `updateProfile({ name, email })`, `deleteAccount(password)`
 * - `request(path, options)`: the shared API client with the bearer token added. A rejected
 *   token signs the user out; the error is still thrown to the caller.
 * - `retry()`: checks the stored token again when status is 'unavailable'
 *
 * Actions resolve to `{ ok: true, ... }` or `{ ok: false, code, error, fields, sessionLost }`.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

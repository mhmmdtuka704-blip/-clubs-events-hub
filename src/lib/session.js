import { ApiError } from './api.js';

// The session controller owns the bearer token and the signed-in user. It has no React or
// browser dependencies: the API client and storage are passed in, so every flow can be tested.
export const SESSION_STORAGE_KEY = 'campus-session';

// The API answers these two 401 codes when a token is missing, forged, expired or belongs to a
// deleted account. A 401 with any other code (such as INVALID_CREDENTIALS) is not a lost session.
const LOST_SESSION_CODES = new Set(['UNAUTHENTICATED', 'INVALID_TOKEN']);

const UNREACHABLE_MESSAGE = 'We couldn’t reach the server. Check your connection and try again.';

// Keeps the token in browser storage so a reload stays signed in, and in memory as a fallback
// for browsers that block storage (private windows, strict settings).
function createTokenStore(storage) {
  let memory = null;
  let broken = !storage;
  return {
    read() {
      if (!broken) {
        try {
          return storage.getItem(SESSION_STORAGE_KEY) || null;
        } catch {
          broken = true;
        }
      }
      return memory;
    },
    write(token) {
      memory = token;
      if (broken) return;
      try {
        storage.setItem(SESSION_STORAGE_KEY, token);
      } catch {
        broken = true;
      }
    },
    clear() {
      memory = null;
      if (broken) return;
      try {
        storage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        broken = true;
      }
    },
  };
}

const pick = (values = {}, keys) => Object.fromEntries(keys.map((key) => [key, values[key]]));

/**
 * @param {object} options
 * @param {(path: string, options?: object) => Promise<any>} options.request  The shared API client.
 * @param {Storage | null} [options.storage]  Where the token survives a reload.
 *
 * State is `{ status, user, token, reason }`:
 *   status  'loading'       A stored token is being checked with GET /users/me.
 *           'authenticated' `user` is the signed-in `{ id, name, email }`.
 *           'anonymous'     Nobody is signed in.
 *           'unavailable'   A token is stored but the API could not be reached. The token is
 *                           kept, and `retry()` checks it again.
 *   reason  Why the session ended, while anonymous: 'expired' (the server rejected the token),
 *           'signed-out' or 'deleted'. Otherwise null.
 *
 * Actions never throw for API problems. They resolve to `{ ok: true, ... }` or
 * `{ ok: false, status, code, error, fields }`, where `fields` holds per-field messages.
 */
export function createSession({ request, storage = null }) {
  const tokens = createTokenStore(storage);
  const initialToken = tokens.read();
  let state = {
    status: initialToken ? 'loading' : 'anonymous',
    user: null,
    token: initialToken,
    reason: null,
  };
  const listeners = new Set();
  const inFlight = new Map();
  let bootstrapping = null;

  const setState = (changes) => {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
  };
  const signedOut = (reason) => {
    tokens.clear();
    setState({ status: 'anonymous', user: null, token: null, reason });
  };

  // A request that was sent with `token` only counts if that token is still the current one.
  const isCurrent = (token) => tokens.read() === token;

  function bootstrap() {
    if (bootstrapping) return bootstrapping;
    const token = tokens.read();
    if (!token) {
      if (state.status !== 'anonymous') setState({ status: 'anonymous', user: null, token: null });
      return Promise.resolve();
    }
    if (state.status === 'authenticated' && state.token === token) return Promise.resolve();
    setState({ status: 'loading', token });
    const attempt = request('/users/me', { token })
      .then(
        (user) => {
          if (isCurrent(token)) setState({ status: 'authenticated', user, token, reason: null });
        },
        (error) => {
          if (!isCurrent(token)) return;
          // Only a 401 proves the token is bad. A network or server error keeps it for a retry.
          if (error instanceof ApiError && error.status === 401) signedOut('expired');
          else setState({ status: 'unavailable' });
        },
      )
      .finally(() => {
        if (bootstrapping === attempt) bootstrapping = null;
      });
    bootstrapping = attempt;
    return attempt;
  }

  function failure(error) {
    if (!(error instanceof ApiError)) throw error;
    return {
      ok: false,
      status: error.status,
      code: error.code,
      error: error.code === 'NETWORK_ERROR' ? UNREACHABLE_MESSAGE : error.message,
      fields: error.fields,
      // True when the server says the session itself is no longer valid.
      sessionLost: error.status === 401 && LOST_SESSION_CODES.has(error.code),
    };
  }

  // Each action runs one at a time, so a double click cannot send the same request twice.
  function once(name, work) {
    if (inFlight.has(name)) return inFlight.get(name);
    const running = work()
      .catch(failure)
      .finally(() => inFlight.delete(name));
    inFlight.set(name, running);
    return running;
  }

  // A request that carries the current token. If the server says the session is gone, the stored
  // credentials are cleared so every view sees the same signed-out state.
  async function authorizedRequest(path, options = {}) {
    const token = state.token;
    try {
      return await request(path, { ...options, token: token ?? undefined });
    } catch (error) {
      const lost =
        error instanceof ApiError && error.status === 401 && LOST_SESSION_CODES.has(error.code);
      if (token && lost && isCurrent(token)) signedOut('expired');
      throw error;
    }
  }

  function startSession(response) {
    if (typeof response?.token !== 'string' || !response.token || !response.user?.id)
      throw new ApiError(200, 'INVALID_RESPONSE', 'The server sent an invalid response.');
    tokens.write(response.token);
    setState({ status: 'authenticated', user: response.user, token: response.token, reason: null });
    return { ok: true, user: response.user };
  }

  const notSignedIn = () => ({
    ok: false,
    status: 401,
    code: 'UNAUTHENTICATED',
    error: 'Log in to continue.',
    sessionLost: true,
  });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Checks a stored token with GET /users/me. Safe to call more than once. */
    bootstrap,
    /** Checks the stored token again after an 'unavailable' result. */
    retry: bootstrap,

    register: (values) =>
      once('register', async () =>
        startSession(
          await request('/auth/register', {
            method: 'POST',
            body: pick(values, ['name', 'email', 'password', 'confirmPassword']),
          }),
        ),
      ),
    login: (values) =>
      once('login', async () =>
        startSession(
          await request('/auth/login', {
            method: 'POST',
            body: pick(values, ['email', 'password']),
          }),
        ),
      ),
    // The API issues stateless tokens and has no logout route, so signing out forgets the
    // token here. The old token stays valid on the server until it expires.
    logout: () => signedOut('signed-out'),

    updateProfile: (values) =>
      once('updateProfile', async () => {
        if (state.status !== 'authenticated') return notSignedIn();
        const user = await authorizedRequest('/users/me', {
          method: 'PATCH',
          body: pick(values, ['name', 'email']),
        });
        setState({ user });
        return { ok: true, user };
      }),
    deleteAccount: (password) =>
      once('deleteAccount', async () => {
        if (state.status !== 'authenticated') return notSignedIn();
        await authorizedRequest('/users/me', { method: 'DELETE', body: { password } });
        signedOut('deleted');
        return { ok: true };
      }),

    /** For other views: calls the API with the current token and handles an expired session. */
    request: authorizedRequest,

    /** Called when another tab changes or clears the stored token. */
    syncFromStorage() {
      const token = tokens.read();
      if (token === state.token) return Promise.resolve();
      if (!token) {
        setState({ status: 'anonymous', user: null, token: null, reason: 'signed-out' });
        return Promise.resolve();
      }
      bootstrapping = null;
      setState({ status: 'loading', user: null, token });
      return bootstrap();
    },
  };
}

import { HttpError } from '../errors.js';
import { InvalidTokenError, verifyToken } from './tokens.js';
import { findUserById } from './users.js';

// A JWT is base64url segments joined by dots. Anything else is rejected before verification.
const bearerPattern = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i;
const MAX_TOKEN_LENGTH = 4096;

/**
 * The shared authentication contract for the events, clubs and RSVP routers.
 *
 *   requireAuth  Needs a valid bearer token. Sets `req.user = { id, name, email }`, read from the
 *                database on every request, so a deleted account stops working at once.
 *                Without a token it answers 401 UNAUTHENTICATED; with a bad, expired or
 *                orphaned token it answers 401 INVALID_TOKEN.
 *   optionalAuth Same, but a request without an Authorization header continues with
 *                `req.user = null`. A header that is present but invalid is still rejected, so
 *                an expired session is never silently treated as a guest.
 *
 * Derive ownership (ownerId, creatorId, RSVP userId) from `req.user.id`, never from the body.
 */
export function createAuthMiddleware({ pool, config }) {
  async function authenticate(req) {
    const header = req.get('authorization');
    if (header === undefined) return null;
    const match = bearerPattern.exec(header);
    if (!match || match[1].length > MAX_TOKEN_LENGTH) throw new InvalidTokenError();
    const userId = await verifyToken(match[1], config);
    const user = await findUserById(pool, userId);
    if (!user) throw new InvalidTokenError();
    return user;
  }

  // RFC 6750 asks a 401 to say which scheme the server expects.
  const challenge = (res, error) => {
    if (error instanceof HttpError && error.status === 401) res.set('WWW-Authenticate', 'Bearer');
    return error;
  };

  async function requireAuth(req, res, next) {
    try {
      const user = await authenticate(req);
      if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      req.user = user;
    } catch (error) {
      throw challenge(res, error);
    }
    next();
  }

  async function optionalAuth(req, res, next) {
    try {
      req.user = await authenticate(req);
    } catch (error) {
      throw challenge(res, error);
    }
    next();
  }

  return { requireAuth, optionalAuth };
}

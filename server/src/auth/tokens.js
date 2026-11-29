import { jwtVerify, SignJWT } from 'jose';
import { HttpError } from '../errors.js';

// Sessions last 12 hours. The frontend has no refresh flow, so the user signs in again after.
export const TOKEN_TTL_SECONDS = 12 * 60 * 60;
export const TOKEN_ISSUER = 'campus-events-hub-api';
export const TOKEN_AUDIENCE = 'campus-events-hub-web';
const ALGORITHM = 'HS256';

const keyFor = (config) => new TextEncoder().encode(config.jwtSecret);

export class InvalidTokenError extends HttpError {
  constructor() {
    super(401, 'INVALID_TOKEN', 'Your session is invalid or has expired. Sign in again.');
  }
}

// `now` (milliseconds) exists so tests can create tokens that are already expired.
export async function signToken(userId, config, { now = Date.now() } = {}) {
  const issuedAt = Math.floor(now / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + TOKEN_TTL_SECONDS)
    .sign(keyFor(config));
}

// Returns the user id from the subject claim. Every failure looks the same to the caller, so
// the response never says whether a token was forged, expired or issued for another service.
export async function verifyToken(token, config, { now = Date.now() } = {}) {
  try {
    const { payload } = await jwtVerify(token, keyFor(config), {
      algorithms: [ALGORITHM],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      requiredClaims: ['sub', 'exp', 'iat'],
      currentDate: new Date(now),
    });
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('missing subject');
    return payload.sub;
  } catch {
    throw new InvalidTokenError();
  }
}

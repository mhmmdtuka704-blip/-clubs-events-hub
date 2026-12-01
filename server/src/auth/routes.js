import { Router } from 'express';
import { HttpError } from '../errors.js';
import { createPasswordHasher } from './passwords.js';
import { signToken } from './tokens.js';
import {
  createUser,
  deleteUser,
  findCredentialsByEmail,
  findPasswordHash,
  FOREIGN_KEY_VIOLATION,
  toPublicUser,
  UNIQUE_VIOLATION,
  updateUser,
} from './users.js';
import {
  parseLogin,
  parsePasswordConfirmation,
  parseProfileUpdate,
  parseRegistration,
} from './validation.js';

const emailTaken = () =>
  new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Try logging in.', {
    email: 'An account with this email already exists. Try logging in.',
  });

export function createAccountRouter({ pool, config, auth }) {
  const router = Router();
  const passwords = createPasswordHasher({ rounds: config.bcryptRounds });
  const { requireAuth } = auth;

  router.post('/auth/register', async (req, res) => {
    const { name, email, password } = parseRegistration(req.body);
    const passwordHash = await passwords.hash(password);
    let user;
    try {
      // The unique index decides duplicates, so two simultaneous sign-ups cannot both succeed.
      user = await createUser(pool, { name, email, passwordHash });
    } catch (error) {
      throw error.code === UNIQUE_VIOLATION ? emailTaken() : error;
    }
    res.status(201).json({ token: await signToken(user.id, config), user });
  });

  router.post('/auth/login', async (req, res) => {
    const { email, password } = parseLogin(req.body);
    const account = await findCredentialsByEmail(pool, email);
    // One answer for an unknown email and a wrong password, so login cannot be used to probe
    // which addresses have accounts.
    if (!(await passwords.verify(password, account?.passwordHash ?? null)))
      throw new HttpError(
        401,
        'INVALID_CREDENTIALS',
        'Email or password is incorrect. Please try again.',
      );
    res.json({ token: await signToken(account.id, config), user: toPublicUser(account) });
  });

  // There is deliberately no /users/:id route. A user can only ever reach their own record,
  // and the id always comes from the verified token.
  router.get('/users/me', requireAuth, (req, res) => {
    res.json(req.user);
  });

  router.patch('/users/me', requireAuth, async (req, res) => {
    const update = parseProfileUpdate(req.body);
    let user;
    try {
      user = await updateUser(pool, req.user.id, update);
    } catch (error) {
      throw error.code === UNIQUE_VIOLATION ? emailTaken() : error;
    }
    // The account can disappear between authentication and the update.
    if (!user) throw new HttpError(401, 'INVALID_TOKEN', 'Your session is invalid. Sign in again.');
    res.json(user);
  });

  router.delete('/users/me', requireAuth, async (req, res) => {
    const password = parsePasswordConfirmation(req.body);
    const hash = await findPasswordHash(pool, req.user.id);
    // 403, not 401: the session is fine, so the client must not treat this as a sign-out.
    if (!(await passwords.verify(password, hash)))
      throw new HttpError(403, 'INCORRECT_PASSWORD', 'The password is incorrect.', {
        password: 'The password is incorrect.',
      });
    try {
      // Foreign keys decide what happens next (see migration 001): RSVPs cascade, while owned
      // clubs and created events block the deletion.
      await deleteUser(pool, req.user.id);
    } catch (error) {
      if (error.code === FOREIGN_KEY_VIOLATION)
        throw new HttpError(
          409,
          'ACCOUNT_HAS_DEPENDENCIES',
          'Remove the clubs and events you manage before deleting your account.',
        );
      throw error;
    }
    res.status(204).end();
  });

  return router;
}

import bcrypt from 'bcryptjs';
import { PASSWORD_MAX_BYTES, passwordBytes } from './validation.js';

// Cost 12 is a common production setting. Tests pass a lower value to stay fast.
export const DEFAULT_BCRYPT_ROUNDS = 12;

export function createPasswordHasher({ rounds = DEFAULT_BCRYPT_ROUNDS } = {}) {
  // Hashed once, on first use, with the real cost factor. Checking it for unknown emails makes
  // a failed login take about as long whether or not the account exists.
  let decoy;
  const decoyHash = () => (decoy ??= bcrypt.hash('not-a-real-password-1', rounds));

  return {
    hash: (password) => bcrypt.hash(password, rounds),
    // Pass hash = null when no account matched. The result is false in that case.
    async verify(password, hash) {
      const matches = await bcrypt.compare(password, hash ?? (await decoyHash()));
      // Longer input would be truncated by bcrypt and could match a shorter stored password.
      return Boolean(hash) && matches && passwordBytes(password) <= PASSWORD_MAX_BYTES;
    },
  };
}

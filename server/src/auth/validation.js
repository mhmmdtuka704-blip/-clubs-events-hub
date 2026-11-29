import { HttpError } from '../errors.js';

// Limits mirror the Phase 1 form rules. bcrypt only reads the first 72 bytes of a password,
// so a longer password would be silently truncated; it is rejected instead.
export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const EMAIL_MAX = 254;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// PostgreSQL text cannot hold NUL, and control characters have no place in names or emails.
const controlCharacters = /[\u0000-\u001f\u007f]/;

const message = 'Please check the highlighted fields.';
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// Non-string values become '' so they fail validation instead of turning into "[object Object]".
const text = (value) => (typeof value === 'string' ? value : '');

export const normalizeEmail = (value) => text(value).trim().toLowerCase();
export const passwordBytes = (password) => Buffer.byteLength(password, 'utf8');

function checkName(value, fields) {
  const name = text(value).trim();
  // Count code points, as PostgreSQL's char_length does; one emoji is two UTF-16 units.
  const length = Array.from(name).length;
  if (length < NAME_MIN || length > NAME_MAX || controlCharacters.test(name))
    fields.name = `Use between ${NAME_MIN} and ${NAME_MAX} characters for your name.`;
  return name;
}

function checkEmail(value, fields) {
  const email = normalizeEmail(value);
  if (!emailPattern.test(email) || email.length > EMAIL_MAX || controlCharacters.test(email))
    fields.email = 'Enter a valid email address.';
  return email;
}

function checkNewPassword(value, fields) {
  const password = text(value);
  if (passwordBytes(password) > PASSWORD_MAX_BYTES)
    fields.password = `Use at most ${PASSWORD_MAX_BYTES} bytes. Accented letters and emoji count as more than one.`;
  else if (
    password.length < PASSWORD_MIN ||
    password.includes('\u0000') ||
    !/[a-zA-Z]/.test(password) ||
    !/\d/.test(password)
  )
    fields.password = `Use ${PASSWORD_MIN} to ${PASSWORD_MAX_BYTES} characters, including a letter and a number.`;
  return password;
}

function fail(fields, text = message) {
  if (Object.keys(fields).length) throw new HttpError(400, 'VALIDATION_ERROR', text, fields);
}

// A missing body arrives as undefined; fields are then reported one by one.
function bodyOf(body) {
  if (body === undefined) return {};
  if (!isRecord(body))
    throw new HttpError(400, 'VALIDATION_ERROR', 'Send a JSON object in the request body.');
  return body;
}

export function parseRegistration(body) {
  const input = bodyOf(body);
  const fields = {};
  const name = checkName(input.name, fields);
  const email = checkEmail(input.email, fields);
  const password = checkNewPassword(input.password, fields);
  if (!text(input.confirmPassword)) fields.confirmPassword = 'Confirm your password.';
  else if (input.confirmPassword !== password)
    fields.confirmPassword = 'The passwords do not match.';
  fail(fields);
  return { name, email, password };
}

// Login only checks the shape. Whether the account exists is never reported.
export function parseLogin(body) {
  const input = bodyOf(body);
  const fields = {};
  const email = normalizeEmail(input.email);
  if (!emailPattern.test(email) || email.length > EMAIL_MAX || controlCharacters.test(email))
    fields.email = 'Enter a valid email address.';
  const password = text(input.password);
  if (!password) fields.password = 'Enter your password.';
  else if (password.length > 1024) fields.password = 'Enter your password.';
  fail(fields, 'Please complete the login form.');
  return { email, password };
}

export function parseProfileUpdate(body) {
  const input = bodyOf(body);
  const fields = {};
  const update = {};
  if (input.name !== undefined) update.name = checkName(input.name, fields);
  if (input.email !== undefined) update.email = checkEmail(input.email, fields);
  if (!Object.keys(update).length && !Object.keys(fields).length)
    throw new HttpError(400, 'VALIDATION_ERROR', 'Send a name, an email, or both to update.');
  fail(fields);
  return update;
}

export function parsePasswordConfirmation(body) {
  const input = bodyOf(body);
  const password = text(input.password);
  if (!password || password.length > 1024) fail({ password: 'Enter your password to confirm.' });
  return password;
}

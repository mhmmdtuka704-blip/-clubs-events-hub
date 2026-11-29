import { HttpError } from '../errors.js';

export const profileProperties = {
  name: { type: 'string', minLength: 1, maxLength: 100 },
  category: { type: 'string', minLength: 1, maxLength: 60 },
  initials: { type: 'string', minLength: 1, maxLength: 8 },
  members: { type: 'integer', minimum: 0, maximum: 2147483647 },
  tagline: { type: 'string', minLength: 1, maxLength: 160 },
  description: { type: 'string', minLength: 1, maxLength: 4000 },
  contact: { type: 'string', format: 'email', minLength: 1, maxLength: 254 },
  founded: { type: 'integer', minimum: 1000, maximum: 9999 },
};

export function validateProfile(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length)
    throw new HttpError(400, 'VALIDATION_ERROR', 'Send a JSON object with club profile fields.');

  const fields = Object.create(null);
  const profile = {};
  for (const key of Object.keys(body)) {
    if (!Object.hasOwn(profileProperties, key)) fields[key] = 'This field cannot be set.';
  }
  for (const [key, rule] of Object.entries(profileProperties)) {
    if (partial && !Object.hasOwn(body, key)) continue;
    const value = body[key];
    if (rule.type === 'integer') {
      if (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum)
        fields[key] = `Enter a whole number from ${rule.minimum} to ${rule.maximum}.`;
      profile[key] = value;
    } else {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (
        !trimmed ||
        !trimmed.isWellFormed() ||
        trimmed.includes('\0') ||
        [...trimmed].length > rule.maxLength
      )
        fields[key] = `Enter text up to ${rule.maxLength} characters.`;
      else if (key === 'contact' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
        fields.contact = 'Enter a public contact email address.';
      profile[key] = trimmed;
    }
  }
  if (Object.keys(fields).length)
    throw new HttpError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
  return profile;
}

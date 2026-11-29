import { profileProperties } from '../clubs/profile.js';

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const response = (description, schema) => ({ description, content: json(schema) });
const error = (description) => response(description, ref('ApiError'));
const body = (schema) => ({ required: true, content: json(ref(schema)) });
const protectedRoute = { tags: ['Clubs'], security: [{ bearerAuth: [] }] };
const unauthenticated = error(
  'UNAUTHENTICATED or INVALID_TOKEN. A valid bearer token is required.',
);
const forbidden = error('NOT_CLUB_OWNER. Only the owner may modify this club.');
const missing = error('CLUB_NOT_FOUND. No club has this ID.');
const inputErrors = {
  400: error('VALIDATION_ERROR or INVALID_JSON. Field errors identify invalid profile values.'),
  413: error('BODY_TOO_LARGE. The JSON request exceeds the API limit.'),
  415: error('UNSUPPORTED_BODY. Unsupported request encoding.'),
};
const example = {
  name: 'Chess Club',
  category: 'Games',
  initials: 'CC',
  members: 12,
  tagline: 'Your next move starts here.',
  description: 'Students meet to play chess and welcome new players.',
  contact: 'chess@campus.example',
  founded: 2026,
};

export const clubSchemas = {
  ClubCreate: {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(profileProperties),
    properties: profileProperties,
    example,
  },
  ClubPatch: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    properties: profileProperties,
    example: { members: 13 },
  },
  Club: {
    type: 'object',
    required: ['id', 'ownerId', ...Object.keys(profileProperties)],
    properties: {
      id: { type: 'string', description: 'Stable seed slug or opaque generated text ID.' },
      ownerId: { type: 'string', description: 'ID of the account that owns this profile.' },
      ...profileProperties,
    },
  },
};

export const clubPaths = {
  '/clubs': {
    get: {
      tags: ['Clubs'],
      summary: 'List public club profiles in name and ID order',
      security: [],
      responses: {
        200: response('Club profiles, or an empty items array.', {
          type: 'object',
          required: ['items'],
          properties: { items: { type: 'array', items: ref('Club') } },
        }),
      },
    },
    post: {
      ...protectedRoute,
      summary: 'Create a club as the signed-in user',
      description: 'Any registered user can create a club. The server assigns its ID and owner.',
      requestBody: body('ClubCreate'),
      responses: {
        201: response('Created club profile.', ref('Club')),
        ...inputErrors,
        401: unauthenticated,
      },
    },
  },
  '/clubs/{id}': {
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    get: {
      tags: ['Clubs'],
      security: [],
      summary: 'Read one public club profile',
      responses: { 200: response('Club profile.', ref('Club')), 404: missing },
    },
    patch: {
      ...protectedRoute,
      summary: 'Update one or more profile fields as the club owner',
      requestBody: body('ClubPatch'),
      responses: {
        200: response('Updated club profile.', ref('Club')),
        ...inputErrors,
        401: unauthenticated,
        403: forbidden,
        404: missing,
      },
    },
    delete: {
      ...protectedRoute,
      summary: 'Delete an unreferenced club as its owner',
      responses: {
        204: { description: 'Club deleted. Empty response body.' },
        401: unauthenticated,
        403: forbidden,
        404: missing,
        409: error(
          'CLUB_HAS_EVENTS. Remove or reassign all referencing events, including past ones.',
        ),
      },
    },
  },
};

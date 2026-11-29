import { categories } from '../../../src/data/seed.js';
import { eventInputProperties } from '../events/validation.js';

/**
 * OpenAPI 3.0.3 paths, schemas, and examples for `/api/events`.
 *
 * Public reads (`GET /events`, `GET /events/{id}`) declare `security: [{}, { bearerAuth: [] }]`
 * so Swagger UI can invoke them either signed-out or with a bearer token (to personalize
 * `viewerCanManage` / `viewerHasRsvp` or filter with `?mine=true`).
 */

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema, extras = {}) => ({ 'application/json': { schema, ...extras } });
const response = (description, schema, extras = {}) => ({
  description,
  content: json(schema, extras),
});
const error = (description) => response(description, ref('ApiError'));
const body = (schema, extras = {}) => ({ required: true, content: json(ref(schema), extras) });

const optionalAuthSecurity = [{}, { bearerAuth: [] }];
const requiredAuthSecurity = [{ bearerAuth: [] }];

const unauthenticated = error(
  'UNAUTHENTICATED or INVALID_TOKEN. A valid bearer token is required (`WWW-Authenticate: Bearer`).',
);
const forbidden = error(
  'NOT_EVENT_CREATOR. Only the creator of this event may modify or delete it.',
);
const missing = error('EVENT_NOT_FOUND. No event exists with this ID.');
const inputErrors = {
  400: error('VALIDATION_ERROR or INVALID_JSON. Invalid fields are listed in `error.fields`.'),
  413: error('BODY_TOO_LARGE. The JSON request exceeds the 64 KB API limit.'),
  415: error('UNSUPPORTED_BODY. Unsupported request encoding.'),
};

const createExample = {
  title: 'Campus Accessibility Hackathon',
  summary: 'Team up for an afternoon sprint improving student web tools.',
  description:
    'Work in small interdisciplinary groups to prototype practical accessibility improvements across student projects, with mentors on hand throughout the afternoon.',
  clubId: 'tech-collective',
  category: 'Technology',
  location: 'Innovation Lab, Building B',
  date: '2027-03-18',
  time: '16:30',
  capacity: 40,
  bring: ['Bring your laptop and charger', 'All experience levels welcome'],
};

const savedEventExample = {
  id: 'web-workshop',
  creatorId: '6d5f6f98-4b7f-4a1e-9c0c-8d1a2b3c4d5e',
  ...createExample,
  startsAt: '2027-03-18T14:30:00.000Z',
  rsvpCount: 12,
  viewerHasRsvp: false,
  viewerCanManage: true,
};

const requiredCreateFields = Object.keys(eventInputProperties).filter((key) => key !== 'bring');

export const eventSchemas = {
  EventCreate: {
    type: 'object',
    additionalProperties: false,
    required: requiredCreateFields,
    properties: eventInputProperties,
    example: createExample,
  },
  EventPatch: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    properties: eventInputProperties,
    example: {
      location: 'Engineering Hall, Room 204',
      capacity: 45,
    },
  },
  Event: {
    type: 'object',
    required: [
      'id',
      'creatorId',
      ...Object.keys(eventInputProperties),
      'startsAt',
      'rsvpCount',
      'viewerHasRsvp',
      'viewerCanManage',
    ],
    properties: {
      id: {
        type: 'string',
        description: 'Stable demo slug or database-generated opaque text ID.',
      },
      creatorId: {
        type: 'string',
        description: 'User ID of the student who published this event.',
      },
      ...eventInputProperties,
      startsAt: {
        type: 'string',
        format: 'date-time',
        description: 'UTC ISO-8601 instant computed from `date` and `time` in `APP_TIME_ZONE`.',
      },
      rsvpCount: {
        type: 'integer',
        minimum: 0,
        description: 'Total confirmed attendees (0 before the RSVP migration is applied).',
      },
      viewerHasRsvp: {
        type: 'boolean',
        description: 'Whether the signed-in caller holds an RSVP (`false` for guests).',
      },
      viewerCanManage: {
        type: 'boolean',
        description: 'Whether the signed-in caller created this event (`false` for guests).',
      },
    },
    example: savedEventExample,
  },
};

export const eventPaths = {
  '/events': {
    get: {
      tags: ['Events'],
      summary: 'List events in chronological order with optional search and filters',
      description:
        'Publicly readable. Every word in `q` must match across `title`, `summary`, or `location` in any order, combined with `club`, `category`, `date`, and `period` (`today` or `week` in `APP_TIME_ZONE`). Passing `mine=true` requires a bearer token and restricts results to events created by the caller.',
      security: optionalAuthSecurity,
      parameters: [
        {
          name: 'q',
          in: 'query',
          required: false,
          description: 'Multi-word search matched across title, summary, and location.',
          schema: { type: 'string', maxLength: 200 },
          example: 'workshop innovation',
        },
        {
          name: 'club',
          in: 'query',
          required: false,
          description: 'Filter by hosting club ID.',
          schema: { type: 'string' },
          example: 'tech-collective',
        },
        {
          name: 'category',
          in: 'query',
          required: false,
          description: 'Filter by event category.',
          schema: { type: 'string', enum: categories },
        },
        {
          name: 'date',
          in: 'query',
          required: false,
          description: 'Exact campus calendar date (YYYY-MM-DD).',
          schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        },
        {
          name: 'period',
          in: 'query',
          required: false,
          description: 'Relative campus calendar window (`today` or Monday–Sunday `week`).',
          schema: { type: 'string', enum: ['today', 'week'] },
        },
        {
          name: 'mine',
          in: 'query',
          required: false,
          description:
            'Set `true` (with a bearer token) to list only events created by the caller.',
          schema: { type: 'boolean' },
        },
      ],
      responses: {
        200: response(
          'Chronologically ordered events matching all supplied filters.',
          {
            type: 'object',
            required: ['items'],
            properties: { items: { type: 'array', items: ref('Event') } },
          },
          { example: { items: [savedEventExample] } },
        ),
        400: error('VALIDATION_ERROR. One or more filter query parameters are malformed.'),
        401: error(
          'UNAUTHENTICATED when `mine=true` is requested without a token, or INVALID_TOKEN if an invalid bearer header was sent.',
        ),
      },
    },
    post: {
      tags: ['Events'],
      security: requiredAuthSecurity,
      summary: 'Publish a new campus event as the signed-in user',
      description:
        'Derives `creatorId` from the verified bearer token, validates `clubId` against existing clubs, and requires a future campus `date` and `time`.',
      requestBody: body('EventCreate', { example: createExample }),
      responses: {
        201: response('Created event with computed `startsAt` and viewer flags.', ref('Event'), {
          example: savedEventExample,
        }),
        ...inputErrors,
        401: unauthenticated,
      },
    },
  },
  '/events/{id}': {
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    get: {
      tags: ['Events'],
      security: optionalAuthSecurity,
      summary: 'Read a single event with RSVP count and viewer state',
      responses: {
        200: response('Event detail record.', ref('Event'), { example: savedEventExample }),
        401: error('INVALID_TOKEN. An invalid or expired bearer header was sent.'),
        404: missing,
      },
    },
    patch: {
      tags: ['Events'],
      security: requiredAuthSecurity,
      summary: 'Update an event as its creator',
      description:
        'Acquires a `SELECT ... FOR UPDATE` lock on the event row inside a transaction so capacity reductions cannot drop below active RSVPs (`409 CAPACITY_BELOW_RSVPS`).',
      requestBody: body('EventPatch'),
      responses: {
        200: response('Updated event.', ref('Event')),
        ...inputErrors,
        401: unauthenticated,
        403: forbidden,
        404: missing,
        409: error(
          'CAPACITY_BELOW_RSVPS. Requested capacity is smaller than the current confirmed RSVP count.',
        ),
      },
    },
    delete: {
      tags: ['Events'],
      security: requiredAuthSecurity,
      summary: 'Delete an event and cascade cleanup to its RSVPs as its creator',
      responses: {
        204: { description: 'Event deleted. Empty response body.' },
        401: unauthenticated,
        403: forbidden,
        404: missing,
      },
    },
  },
};

const json = (schema) => ({ 'application/json': { schema } });
const error = (description) => ({
  description,
  content: json({ $ref: '#/components/schemas/ApiError' }),
});
const rsvp = { $ref: '#/components/schemas/Rsvp' };
const secured = { tags: ['RSVPs'], security: [{ bearerAuth: [] }] };
const unauthorized = error('UNAUTHENTICATED or INVALID_TOKEN. Sign in with a valid bearer token.');
const invalid = error(
  'VALIDATION_ERROR for unexpected body fields, or INVALID_JSON for malformed JSON.',
);
const idParameter = [
  { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Event ID.' },
];

export const rsvpSchemas = {
  Rsvp: {
    type: 'object',
    required: ['id', 'eventId'],
    additionalProperties: false,
    properties: { id: { type: 'string' }, eventId: { type: 'string' } },
  },
};

export const rsvpPaths = {
  '/users/me/rsvps': {
    get: {
      ...secured,
      summary: 'List your own RSVPs',
      responses: {
        200: {
          description: 'Your bookings, including an empty list when you have none.',
          content: json({
            type: 'object',
            required: ['items'],
            properties: { items: { type: 'array', items: rsvp } },
          }),
        },
        401: unauthorized,
      },
    },
  },
  '/events/{id}/rsvps': {
    parameters: idParameter,
    post: {
      ...secured,
      summary: 'Reserve one seat for yourself',
      description: 'Send no body. The session identifies the attendee.',
      responses: {
        201: { description: 'Your confirmed reservation.', content: json(rsvp) },
        400: invalid,
        401: unauthorized,
        404: error('EVENT_NOT_FOUND. No such event.'),
        409: error('ALREADY_RSVPED, EVENT_STARTED, or EVENT_FULL. No new reservation was made.'),
      },
    },
  },
  '/events/{id}/rsvps/me': {
    parameters: idParameter,
    delete: {
      ...secured,
      summary: 'Cancel your own RSVP',
      description: 'Send no body. Safe to repeat, including after event deletion.',
      responses: {
        204: { description: 'No reservation remains for you. Empty response.' },
        400: invalid,
        401: unauthorized,
        404: error('EVENT_NOT_FOUND for a malformed event ID.'),
      },
    },
  },
};

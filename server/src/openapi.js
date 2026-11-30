import { authPaths, authSchemas } from './openapi/auth.js';
import { clubPaths, clubSchemas } from './openapi/clubs.js';
import { eventPaths, eventSchemas } from './openapi/events.js';
import { rsvpPaths, rsvpSchemas } from './openapi/rsvps.js';

const health = {
  get: {
    summary: 'Check whether the API can reach PostgreSQL',
    tags: ['System'],
    responses: {
      200: {
        description: 'The API and database are reachable.',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['status'],
              properties: { status: { type: 'string', enum: ['ok'] } },
            },
          },
        },
      },
      503: {
        description: 'The API could not reach the database.',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ApiError' } },
        },
      },
    },
  },
};

export const openApi = {
  openapi: '3.0.3',
  info: {
    title: 'Clubs & Events Hub API',
    version: '0.1.0',
    description: 'CSC443 Phase 2 API for campus clubs, events, accounts and RSVPs.',
  },
  servers: [{ url: '/api' }],
  paths: { '/health': health, ...authPaths, ...clubPaths, ...eventPaths, ...rsvpPaths },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      ...authSchemas,
      ...clubSchemas,
      ...eventSchemas,
      ...rsvpSchemas,
      ApiError: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              fields: { type: 'object', additionalProperties: { type: 'string' } },
            },
          },
        },
      },
    },
  },
};

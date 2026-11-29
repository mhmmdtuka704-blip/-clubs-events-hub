import { performance } from 'node:perf_hooks';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { handleError, HttpError } from './errors.js';
import { openApi } from './openapi.js';
import { createApiRouter } from './routes.js';

export function createApp({ pool, config, logger = console }) {
  const app = express();
  const allowedOrigins = new Set(config.allowedOrigins);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const start = performance.now();
    // Log status and timing without recording URLs, headers or request bodies.
    res.on('finish', () =>
      logger.info(`${req.method} ${res.statusCode} ${Math.round(performance.now() - start)} ms`),
    );
    next();
  });
  app.use(
    cors({
      origin: (origin, callback) => callback(null, Boolean(origin && allowedOrigins.has(origin))),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/openapi.json', (_req, res) => res.json(openApi));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(undefined, { swaggerOptions: { url: '/api/openapi.json' } }),
  );
  app.use('/api', createApiRouter({ pool, config }));
  app.use((_req, _res, next) =>
    next(new HttpError(404, 'NOT_FOUND', 'This route does not exist.')),
  );
  app.use(handleError(logger));
  return app;
}

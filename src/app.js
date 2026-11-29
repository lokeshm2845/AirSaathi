import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { rateLimit } from 'express-rate-limit';
import { createApiRouter } from './routes/api.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Build the Express app. Services are injected so tests can run fully
 * offline with fakes, and so the app never depends on global state.
 */
export function createApp({ airService, aiService, rateLimitPerMinute = 30 }) {
  const app = express();

  // Cloud Run / Render sit behind one proxy; needed for correct client IPs in rate limiting.
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:'],
        // Open-Meteo is allowed as a browser-side fallback when the server is rate-limited.
        'connect-src': ["'self'", 'https://air-quality-api.open-meteo.com', 'https://geocoding-api.open-meteo.com'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(helmet.permittedCrossDomainPolicies());
  app.use((_req, res, next) => {
    // Geolocation is the only browser feature the app needs.
    res.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=()');
    next();
  });
  app.use(compression());

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: rateLimitPerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute and try again.' } },
  });

  app.use('/api', apiLimiter, express.json({ limit: '10kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, createApiRouter({ airService, aiService }));
  app.use('/api', notFound);

  app.use(express.static(PUBLIC_DIR, {
    index: 'index.html',
    maxAge: '1h',
    setHeaders: (res, filePath) => {
      // App code is revalidated on every load (cheap 304s via ETag) so users never run a stale version.
      if (/\.(html|js|css)$/.test(filePath)) res.set('Cache-Control', 'no-cache');
    },
  }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

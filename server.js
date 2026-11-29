import { existsSync } from 'node:fs';
import { loadConfig } from './src/config.js';

// Local development: read secrets from .env (git-ignored). Hosts like Render set real env vars instead.
if (existsSync('.env')) process.loadEnvFile('.env');
import { createApp } from './src/app.js';
import { createAirQualityService } from './src/services/airQuality.js';
import { createGeminiService } from './src/services/gemini.js';

const config = loadConfig();

const app = createApp({
  airService: createAirQualityService({ timeoutMs: config.upstreamTimeoutMs, ttlMs: config.cacheTtlMs }),
  aiService: createGeminiService({
    apiKey: config.geminiApiKey,
    model: config.geminiModel,
    timeoutMs: config.aiTimeoutMs,
  }),
  rateLimitPerMinute: config.rateLimitPerMinute,
});

const server = app.listen(config.port, () => {
  const ai = config.geminiApiKey ? `Gemini (${config.geminiModel})` : 'rules-only (set GEMINI_API_KEY to enable AI)';
  console.log(`AirSathi running on http://localhost:${config.port} · AI: ${ai}`);
});

// Let in-flight requests finish when the platform stops the container.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}

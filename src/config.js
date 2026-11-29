/**
 * Centralised, validated runtime configuration.
 * Everything comes from environment variables so secrets never live in code.
 */

const positiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function loadConfig(env = process.env) {
  return Object.freeze({
    port: positiveInt(env.PORT, 8080),
    nodeEnv: env.NODE_ENV || 'development',
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
    geminiModel: (env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    cacheTtlMs: positiveInt(env.CACHE_TTL_MS, 10 * 60 * 1000),
    upstreamTimeoutMs: positiveInt(env.UPSTREAM_TIMEOUT_MS, 8000),
    aiTimeoutMs: positiveInt(env.AI_TIMEOUT_MS, 15000),
    rateLimitPerMinute: positiveInt(env.RATE_LIMIT_PER_MINUTE, 30),
  });
}

import { Router } from 'express';
import { computeNaqi } from '../engine/naqi.js';
import { findCleanestWindow } from '../engine/forecast.js';
import { buildPlan } from '../engine/recommendations.js';
import {
  validateAirReading, validateCityQuery, validateLocation, validateProfile, validateQuestion,
} from '../validation.js';

const round = (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null);

/**
 * Everything the app knows about "right now, for this household".
 * Rebuilt on the server for every request so the client can never tamper
 * with the numbers the AI is grounded on.
 */
async function buildSnapshot(airService, location, profile, clientAir) {
  const air = clientAir ?? await airService.getAirQuality(location.lat, location.lon);
  const naqi = computeNaqi(air.pollutants);
  const window = findCleanestWindow(air.hourly, { fromTime: air.time });
  const plan = buildPlan({ naqi, window, profile });
  return { location, air, naqi, window, plan, profile };
}

export function createApiRouter({ airService, aiService }) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', ai: aiService.enabled ? 'gemini' : 'rules-only' });
  });

  router.get('/places', async (req, res) => {
    const query = validateCityQuery(req.query.q);
    const places = await airService.searchPlaces(query);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ places });
  });

  router.post('/plan', async (req, res) => {
    const location = validateLocation(req.body?.location);
    const profile = validateProfile(req.body?.profile);
    const clientAir = req.body?.air === undefined ? undefined : validateAirReading(req.body.air);
    const snapshot = await buildSnapshot(airService, location, profile, clientAir);
    const summary = await aiService.summarize(snapshot);

    res.json({
      location,
      air: {
        updatedAt: snapshot.air.time,
        timezone: snapshot.air.timezone,
        naqi: snapshot.naqi,
        usAqi: snapshot.air.usAqi,
        pollutants: Object.fromEntries(
          Object.entries(snapshot.air.pollutants).map(([key, value]) => [key, round(value)]),
        ),
      },
      window: snapshot.window,
      plan: snapshot.plan,
      summary: { text: summary.text, source: summary.source },
    });
  });

  router.post('/chat', async (req, res) => {
    const location = validateLocation(req.body?.location);
    const profile = validateProfile(req.body?.profile);
    const question = validateQuestion(req.body?.question);
    const clientAir = req.body?.air === undefined ? undefined : validateAirReading(req.body.air);
    const snapshot = await buildSnapshot(airService, location, profile, clientAir);
    const reply = await aiService.answer(snapshot, question);
    res.json({ answer: reply.text, source: reply.source });
  });

  return router;
}

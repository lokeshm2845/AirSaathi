import { fetchJson } from '../utils/http.js';
import { TtlCache } from '../utils/ttlCache.js';

const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

const CURRENT_FIELDS = [
  'pm2_5', 'pm10', 'nitrogen_dioxide', 'sulphur_dioxide', 'ozone', 'carbon_monoxide', 'us_aqi',
];

/**
 * Round to ~1 km. This makes nearby users share a cache entry and means we
 * never send or store a household's exact coordinates upstream.
 */
export const coarse = (value) => Math.round(value * 100) / 100;

/** Turn Open-Meteo's column arrays into a list of { time, pm2_5, pm10 }. */
export function toHourlyRows(hourly) {
  if (!hourly || !Array.isArray(hourly.time)) return [];
  return hourly.time.map((time, i) => ({
    time,
    pm2_5: hourly.pm2_5?.[i] ?? null,
    pm10: hourly.pm10?.[i] ?? null,
  }));
}

/**
 * Live air quality + 2-day hourly forecast from Open-Meteo (CAMS model).
 * Free, no API key, global coverage including every Indian city.
 */
export function createAirQualityService({ fetchImpl = fetch, timeoutMs = 8000, ttlMs = 10 * 60 * 1000 } = {}) {
  const airCache = new TtlCache({ ttlMs, maxEntries: 1000 });
  const geoCache = new TtlCache({ ttlMs: 24 * 60 * 60 * 1000, maxEntries: 1000 });

  async function getAirQuality(lat, lon) {
    const latitude = coarse(lat);
    const longitude = coarse(lon);
    const key = `${latitude},${longitude}`;

    return airCache.wrap(key, async () => {
      const params = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        current: CURRENT_FIELDS.join(','),
        hourly: 'pm2_5,pm10',
        forecast_days: '2',
        timezone: 'auto',
      });
      const data = await fetchJson(`${AIR_QUALITY_URL}?${params}`, {
        service: 'Air-quality service',
        timeoutMs,
        fetchImpl,
      });
      const current = data.current ?? {};
      return {
        time: current.time ?? null,
        timezone: data.timezone ?? null,
        pollutants: Object.fromEntries(
          CURRENT_FIELDS.filter((f) => f !== 'us_aqi').map((f) => [f, current[f] ?? null]),
        ),
        usAqi: current.us_aqi ?? null,
        hourly: toHourlyRows(data.hourly),
      };
    });
  }

  async function searchPlaces(query) {
    const key = query.toLowerCase();
    return geoCache.wrap(key, async () => {
      const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
      const data = await fetchJson(`${GEOCODING_URL}?${params}`, {
        service: 'Place search',
        timeoutMs,
        fetchImpl,
      });
      return (data.results ?? []).map((place) => ({
        name: place.name,
        region: place.admin1 ?? '',
        country: place.country ?? '',
        lat: place.latitude,
        lon: place.longitude,
      }));
    });
  }

  return { getAirQuality, searchPlaces };
}

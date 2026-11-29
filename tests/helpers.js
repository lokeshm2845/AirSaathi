/** Shared fixtures so tests never hit the network. */

export const DELHI_WINTER = Object.freeze({
  time: '2026-11-30T08:00',
  timezone: 'Asia/Kolkata',
  pollutants: {
    pm2_5: 215,
    pm10: 320,
    nitrogen_dioxide: 95,
    sulphur_dioxide: 20,
    ozone: 30,
    carbon_monoxide: 2400,
  },
  usAqi: 265,
  hourly: Array.from({ length: 48 }, (_, i) => {
    const day = i < 24 ? '30' : '31';
    const hour = String(i % 24).padStart(2, '0');
    // Smog peaks at night/early morning, clears in the afternoon.
    const h = i % 24;
    const pm25 = h >= 13 && h <= 16 ? 70 : h >= 20 || h <= 8 ? 240 : 150;
    return { time: `2026-11-${day}T${hour}:00`, pm2_5: pm25, pm10: pm25 * 1.5 };
  }),
});

export const CLEAN_AIR = Object.freeze({
  ...DELHI_WINTER,
  pollutants: { pm2_5: 12, pm10: 30, nitrogen_dioxide: 15, sulphur_dioxide: 5, ozone: 40, carbon_monoxide: 300 },
  hourly: DELHI_WINTER.hourly.map((h) => ({ ...h, pm2_5: 12, pm10: 25 })),
});

export function fakeAirService(reading = DELHI_WINTER) {
  const calls = [];
  return {
    calls,
    async getAirQuality(lat, lon) {
      calls.push({ lat, lon });
      return reading;
    },
    async searchPlaces(query) {
      return [{ name: query, region: 'Test Region', country: 'India', lat: 28.6, lon: 77.2 }];
    },
  };
}

export function fakeAiService({ enabled = true } = {}) {
  return {
    enabled,
    async summarize() { return { text: '- Stay indoors this morning', source: enabled ? 'gemini' : 'rules' }; },
    async answer(_snapshot, question) { return { text: `Answer to: ${question}`, source: 'gemini' }; },
  };
}

/** Minimal fetch double that records calls and returns queued responses. */
export function fakeFetch(...responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return {
      ok: (next?.status ?? 200) < 400,
      status: next?.status ?? 200,
      json: async () => next?.body ?? {},
    };
  };
  impl.calls = calls;
  return impl;
}

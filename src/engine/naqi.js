/**
 * India's National Air Quality Index (NAQI) as published by CPCB.
 *
 * NAQI is officially calculated from 24-hour (8-hour for O3/CO) averages.
 * We apply the same breakpoints to the latest hourly concentrations so
 * families get a familiar, India-specific number in real time. This is an
 * approximation and is documented as such in the README.
 */

const INDEX_BANDS = [
  [0, 50],
  [51, 100],
  [101, 200],
  [201, 300],
  [301, 400],
  [401, 500],
];

/**
 * Concentration breakpoints per pollutant (µg/m³, CO in mg/m³).
 * The upper limit of the last band is not defined by CPCB; we extrapolate
 * so the index saturates at 500.
 */
const BREAKPOINTS = Object.freeze({
  pm2_5: [[0, 30], [31, 60], [61, 90], [91, 120], [121, 250], [251, 500]],
  pm10: [[0, 50], [51, 100], [101, 250], [251, 350], [351, 430], [431, 600]],
  nitrogen_dioxide: [[0, 40], [41, 80], [81, 180], [181, 280], [281, 400], [401, 800]],
  ozone: [[0, 50], [51, 100], [101, 168], [169, 208], [209, 748], [749, 1000]],
  carbon_monoxide: [[0, 1], [1.1, 2], [2.1, 10], [10.1, 17], [17.1, 34], [34.1, 50]],
  sulphur_dioxide: [[0, 40], [41, 80], [81, 380], [381, 800], [801, 1600], [1601, 2400]],
});

export const POLLUTANT_LABELS = Object.freeze({
  pm2_5: 'PM2.5',
  pm10: 'PM10',
  nitrogen_dioxide: 'NO₂',
  ozone: 'O₃',
  carbon_monoxide: 'CO',
  sulphur_dioxide: 'SO₂',
});

export const CATEGORIES = Object.freeze([
  { level: 0, key: 'good', label: 'Good', max: 50, color: '#2e9e4f', health: 'Air is clean. Enjoy being outdoors.' },
  { level: 1, key: 'satisfactory', label: 'Satisfactory', max: 100, color: '#8cc63f', health: 'Minor breathing discomfort for sensitive people.' },
  { level: 2, key: 'moderate', label: 'Moderately Polluted', max: 200, color: '#f2c200', health: 'Breathing discomfort for people with lung or heart disease, children and older adults.' },
  { level: 3, key: 'poor', label: 'Poor', max: 300, color: '#f28c28', health: 'Breathing discomfort for most people on prolonged exposure.' },
  { level: 4, key: 'very_poor', label: 'Very Poor', max: 400, color: '#e53935', health: 'Respiratory illness likely on prolonged exposure.' },
  { level: 5, key: 'severe', label: 'Severe', max: 500, color: '#8e1b1b', health: 'Affects healthy people and seriously impacts those with existing diseases.' },
]);

/** Open-Meteo reports CO in µg/m³, CPCB breakpoints use mg/m³. */
const toBreakpointUnits = (pollutant, value) =>
  pollutant === 'carbon_monoxide' ? value / 1000 : value;

/**
 * Sub-index for one pollutant using linear interpolation between breakpoints.
 * @returns {number|null} rounded index (0–500) or null when unknown.
 */
export function subIndex(pollutant, rawValue) {
  const bands = BREAKPOINTS[pollutant];
  if (!bands || typeof rawValue !== 'number' || !Number.isFinite(rawValue) || rawValue < 0) {
    return null;
  }
  const value = toBreakpointUnits(pollutant, rawValue);
  const lastBand = bands.length - 1;

  for (let i = 0; i <= lastBand; i += 1) {
    const [bpLo, bpHi] = bands[i];
    const nextLo = i < lastBand ? bands[i + 1][0] : Infinity;
    // Values that fall in the small gap between bands (e.g. 30.5) belong to the lower band.
    if (value < nextLo || i === lastBand) {
      const [iLo, iHi] = INDEX_BANDS[i];
      const clamped = Math.min(Math.max(value, bpLo), bpHi);
      return Math.round(((iHi - iLo) / (bpHi - bpLo)) * (clamped - bpLo) + iLo);
    }
  }
  return null;
}

/** @param {number|null} aqi */
export function categoryFor(aqi) {
  if (typeof aqi !== 'number' || !Number.isFinite(aqi)) return null;
  return CATEGORIES.find((category) => aqi <= category.max) ?? CATEGORIES[CATEGORIES.length - 1];
}

/**
 * Overall NAQI = the worst pollutant sub-index.
 * @param {Record<string, number|null|undefined>} pollutants
 */
export function computeNaqi(pollutants = {}) {
  const subIndices = {};
  let aqi = null;
  let dominantPollutant = null;

  for (const pollutant of Object.keys(BREAKPOINTS)) {
    const index = subIndex(pollutant, pollutants[pollutant]);
    if (index === null) continue;
    subIndices[pollutant] = index;
    if (aqi === null || index > aqi) {
      aqi = index;
      dominantPollutant = pollutant;
    }
  }

  return {
    aqi,
    category: categoryFor(aqi),
    dominantPollutant,
    dominantLabel: dominantPollutant ? POLLUTANT_LABELS[dominantPollutant] : null,
    subIndices,
  };
}

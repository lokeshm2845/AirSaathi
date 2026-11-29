/**
 * Indicative tail-pipe CO2 emission factors in kg per passenger-km.
 * Rounded averages from public transport-emission datasets (DEFRA / ICCT style
 * figures adjusted for typical Indian vehicles). They are meant to show the
 * direction and rough size of a choice, not to be an audit-grade number.
 */
export const EMISSION_FACTORS = Object.freeze({
  car: 0.17,
  cab: 0.17,
  two_wheeler: 0.06,
  bus: 0.03,
  metro: 0.03,
  cycle: 0,
  walk: 0,
  wfh: 0,
});

export const MODE_LABELS = Object.freeze({
  car: 'Car',
  cab: 'Cab / auto',
  two_wheeler: 'Two-wheeler',
  bus: 'Bus',
  metro: 'Metro',
  cycle: 'Cycle',
  walk: 'Walk',
  wfh: 'Work from home',
});

/** Max one-way distance (km) where a mode is a realistic swap. */
const MAX_PRACTICAL_KM = Object.freeze({ walk: 2, cycle: 8, bus: Infinity, metro: Infinity });

const round1 = (n) => Math.round(n * 10) / 10;

/** Weekly CO2 (kg) for a round-trip commute. */
export function weeklyCommuteKg(mode, oneWayKm, daysPerWeek) {
  const factor = EMISSION_FACTORS[mode] ?? 0;
  return round1(factor * oneWayKm * 2 * daysPerWeek);
}

/**
 * Compare the user's commute with realistic lower-emission alternatives.
 * @param {{ commuteMode: string, commuteKm: number, commuteDaysPerWeek: number }} profile
 */
export function compareCommute({ commuteMode, commuteKm, commuteDaysPerWeek }) {
  const currentKg = weeklyCommuteKg(commuteMode, commuteKm, commuteDaysPerWeek);
  if (commuteMode === 'wfh' || commuteKm === 0 || commuteDaysPerWeek === 0) {
    return { currentKgPerWeek: currentKg, alternatives: [] };
  }

  const candidates = Object.entries(MAX_PRACTICAL_KM)
    .filter(([mode, maxKm]) => mode !== commuteMode && commuteKm <= maxKm)
    .map(([mode]) => ({ mode, kg: weeklyCommuteKg(mode, commuteKm, commuteDaysPerWeek) }));

  // Car-pooling with one colleague halves per-person emissions.
  if (commuteMode === 'car' || commuteMode === 'cab') {
    candidates.push({ mode: 'carpool', kg: round1(currentKg / 2) });
  }

  const alternatives = candidates
    .map(({ mode, kg }) => ({
      mode,
      label: mode === 'carpool' ? 'Car-pool with one person' : MODE_LABELS[mode],
      kgPerWeek: kg,
      savedKgPerWeek: round1(currentKg - kg),
      savedKgPerYear: Math.round((currentKg - kg) * 48),
      percentLess: currentKg > 0 ? Math.round(((currentKg - kg) / currentKg) * 100) : 0,
    }))
    .filter((alt) => alt.savedKgPerWeek > 0)
    .sort((a, b) => b.savedKgPerWeek - a.savedKgPerWeek);

  return { currentKgPerWeek: currentKg, alternatives };
}

import { ValidationError } from './errors.js';

/** Every enum the API accepts. Anything else is rejected, never passed through. */
export const ENUMS = Object.freeze({
  household: ['children', 'elderly', 'pregnant', 'respiratory', 'cardiac'],
  commuteMode: ['car', 'cab', 'two_wheeler', 'bus', 'metro', 'cycle', 'walk', 'wfh'],
  cookingFuel: ['lpg', 'png', 'induction', 'biomass', 'kerosene'],
  heating: ['none', 'electric', 'gas', 'coal_wood'],
});

export const LANGUAGES = Object.freeze({
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  gu: 'Gujarati',
  pa: 'Punjabi',
  ml: 'Malayalam',
});

export const DEFAULT_PROFILE = Object.freeze({
  household: [],
  commuteMode: 'metro',
  commuteKm: 10,
  commuteDaysPerWeek: 5,
  cookingFuel: 'lpg',
  heating: 'none',
  hasAirPurifier: false,
  smokingIndoors: false,
  outdoorExercise: true,
  language: 'en',
});

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Strip control characters and collapse whitespace so free text is safe to log and to prompt with.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
export const cleanText = (value) => String(value).replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();

function number(value, field, { min, max }) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) {
    throw new ValidationError(`${field} must be a number between ${min} and ${max}`, field);
  }
  return n;
}

function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`, field);
  }
  return value;
}

function bool(value, field) {
  if (typeof value !== 'boolean') throw new ValidationError(`${field} must be true or false`, field);
  return value;
}

/** @returns {{ lat: number, lon: number, label: string }} */
export function validateLocation(input) {
  if (!isPlainObject(input)) throw new ValidationError('location is required', 'location');
  const lat = number(input.lat, 'location.lat', { min: -90, max: 90 });
  const lon = number(input.lon, 'location.lon', { min: -180, max: 180 });
  const label = input.label === undefined ? '' : cleanText(input.label).slice(0, 120);
  return { lat, lon, label };
}

/** Merge user input over safe defaults, validating every field. */
export function validateProfile(input = {}) {
  if (!isPlainObject(input)) throw new ValidationError('profile must be an object', 'profile');
  const merged = { ...DEFAULT_PROFILE, ...input };

  if (!Array.isArray(merged.household)) {
    throw new ValidationError('profile.household must be a list', 'profile.household');
  }
  const household = [...new Set(merged.household)].map((m) => oneOf(m, 'profile.household', ENUMS.household));

  return {
    household,
    commuteMode: oneOf(merged.commuteMode, 'profile.commuteMode', ENUMS.commuteMode),
    commuteKm: number(merged.commuteKm, 'profile.commuteKm', { min: 0, max: 200 }),
    commuteDaysPerWeek: Math.round(number(merged.commuteDaysPerWeek, 'profile.commuteDaysPerWeek', { min: 0, max: 7 })),
    cookingFuel: oneOf(merged.cookingFuel, 'profile.cookingFuel', ENUMS.cookingFuel),
    heating: oneOf(merged.heating, 'profile.heating', ENUMS.heating),
    hasAirPurifier: bool(merged.hasAirPurifier, 'profile.hasAirPurifier'),
    smokingIndoors: bool(merged.smokingIndoors, 'profile.smokingIndoors'),
    outdoorExercise: bool(merged.outdoorExercise, 'profile.outdoorExercise'),
    language: oneOf(merged.language, 'profile.language', Object.keys(LANGUAGES)),
  };
}

export function validateQuestion(input) {
  if (typeof input !== 'string') throw new ValidationError('question is required', 'question');
  const question = cleanText(input);
  if (question.length < 3 || question.length > 500) {
    throw new ValidationError('question must be between 3 and 500 characters', 'question');
  }
  return question;
}

const CITY_PATTERN = /^[\p{L}\p{M}\s.,'()-]{2,80}$/u;

export function validateCityQuery(input) {
  const query = typeof input === 'string' ? cleanText(input) : '';
  if (!CITY_PATTERN.test(query)) {
    throw new ValidationError('Enter a city or area name (2–80 letters)', 'q');
  }
  return query;
}

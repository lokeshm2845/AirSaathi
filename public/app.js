/**
 * AirSathi front-end. No framework, no build step: small, fast and easy to audit.
 * All server text is rendered with textContent (never innerHTML) to rule out XSS.
 */

const STORAGE_KEY = 'airsathi.profile.v1';
const REQUEST_TIMEOUT_MS = 25000;
const POLLUTANTS = [
  ['pm2_5', 'PM2.5'], ['pm10', 'PM10'], ['nitrogen_dioxide', 'NO₂'],
  ['ozone', 'O₃'], ['sulphur_dioxide', 'SO₂'], ['carbon_monoxide', 'CO'],
];
const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', gu: 'gu-IN', pa: 'pa-IN', ml: 'ml-IN' };
const DARK_TEXT_CATEGORIES = new Set(['good', 'satisfactory', 'moderate', 'poor']);

const $ = (id) => document.getElementById(id);
const state = { location: null, air: null, lastSummary: '' };

/** Create an element with text and attributes in one go. */
function el(tag, { text, className, attrs = {} } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }).catch((error) => {
    throw new Error(error.name === 'TimeoutError' ? 'The request took too long. Please try again.' : 'You seem to be offline. Check your connection.');
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || 'Something went wrong. Please try again.');
    error.code = data?.error?.code;
    throw error;
  }
  return data;
}

/** Same fallback idea for place search: query Open-Meteo geocoding from the browser. */
async function searchPlacesInBrowser(query) {
  const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Place search is busy right now. Please try again in a minute.');
  const data = await response.json();
  return (data.results ?? []).map((place) => ({
    name: String(place.name ?? ''),
    region: String(place.admin1 ?? ''),
    country: String(place.country ?? ''),
    lat: Number(place.latitude),
    lon: Number(place.longitude),
  })).filter((place) => place.name && Number.isFinite(place.lat) && Number.isFinite(place.lon));
}

/**
 * Fallback: if the server's shared IP is rate-limited by Open-Meteo, fetch the
 * same public data from the visitor's browser (rounded to ~1 km) and let the
 * server validate and use it.
 */
async function fetchAirInBrowser({ lat, lon }) {
  const params = new URLSearchParams({
    latitude: (Math.round(lat * 100) / 100).toString(),
    longitude: (Math.round(lon * 100) / 100).toString(),
    current: 'pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,ozone,carbon_monoxide,us_aqi',
    hourly: 'pm2_5,pm10',
    forecast_days: '2',
    timezone: 'auto',
  });
  const response = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Live air data is busy right now. Please try again in a minute.');
  const data = await response.json();
  const current = data.current ?? {};
  const hourly = data.hourly ?? { time: [] };
  return {
    time: current.time,
    timezone: data.timezone,
    usAqi: current.us_aqi ?? null,
    pollutants: Object.fromEntries(POLLUTANTS.map(([key]) => [key, current[key] ?? null])),
    hourly: hourly.time.map((time, i) => ({ time, pm2_5: hourly.pm2_5?.[i] ?? null, pm10: hourly.pm10?.[i] ?? null })),
  };
}

/* ---------- Profile (kept only in this browser) ---------- */

function readProfile() {
  const form = $('plan-form');
  const data = new FormData(form);
  return {
    household: data.getAll('household'),
    commuteMode: data.get('commuteMode'),
    commuteKm: Number(data.get('commuteKm') || 0),
    commuteDaysPerWeek: Number(data.get('commuteDaysPerWeek') || 0),
    cookingFuel: data.get('cookingFuel'),
    heating: data.get('heating'),
    language: data.get('language'),
    outdoorExercise: data.has('outdoorExercise'),
    hasAirPurifier: data.has('hasAirPurifier'),
    smokingIndoors: data.has('smokingIndoors'),
  };
}

function saveProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ profile, location: state.location }));
  } catch { /* storage may be blocked; the app works without it */ }
}

function restoreProfile() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    return;
  }
  if (!saved?.profile) return;
  const form = $('plan-form');
  const { profile } = saved;
  for (const box of form.querySelectorAll('input[name="household"]')) box.checked = profile.household?.includes(box.value);
  for (const name of ['commuteMode', 'commuteKm', 'commuteDaysPerWeek', 'cookingFuel', 'heating', 'language']) {
    if (profile[name] !== undefined && form.elements[name]) form.elements[name].value = profile[name];
  }
  for (const name of ['outdoorExercise', 'hasAirPurifier', 'smokingIndoors']) {
    if (form.elements[name]) form.elements[name].checked = Boolean(profile[name]);
  }
  if (saved.location) setLocation(saved.location);
}

/* ---------- Location ---------- */

function setLocation(location) {
  state.location = location;
  state.air = null;
  $('location-status').textContent = `Selected: ${location.label}`;
  if (location.label && !$('city').value) $('city').value = location.label.split(',')[0];
}

async function searchCity() {
  const query = $('city').value.trim();
  const status = $('location-status');
  const results = $('place-results');
  if (query.length < 2) {
    status.textContent = 'Type at least 2 letters of your city or area.';
    $('city').focus();
    return;
  }
  status.textContent = 'Searching…';
  try {
    let places;
    try {
      ({ places } = await api(`/api/places?q=${encodeURIComponent(query)}`));
    } catch (error) {
      if (error.code !== 'UPSTREAM_UNAVAILABLE') throw error;
      places = await searchPlacesInBrowser(query);
    }
    results.replaceChildren();
    if (!places.length) {
      results.hidden = true;
      status.textContent = 'No matching places found. Try a nearby city.';
      return;
    }
    places.forEach((place, index) => {
      const label = [place.name, place.region, place.country].filter(Boolean).join(', ');
      const input = el('input', { attrs: { type: 'radio', name: 'place', value: String(index) } });
      input.addEventListener('change', () => setLocation({ lat: place.lat, lon: place.lon, label }));
      results.append(el('label', { className: 'chip' }, [input, document.createTextNode(` ${label}`)]));
    });
    results.hidden = false;
    const first = results.querySelector('input');
    first.checked = true;
    first.dispatchEvent(new Event('change'));
    status.textContent = `${places.length} match${places.length > 1 ? 'es' : ''} found. Selected the first one — change it if needed.`;
  } catch (error) {
    status.textContent = error.message;
  }
}

function useMyLocation() {
  const status = $('location-status');
  if (!('geolocation' in navigator)) {
    status.textContent = 'Location is not available in this browser. Please search for your city.';
    return;
  }
  status.textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(
    (position) => {
      $('place-results').hidden = true;
      setLocation({ lat: position.coords.latitude, lon: position.coords.longitude, label: 'Your current location' });
    },
    () => { status.textContent = 'We could not get your location. Please search for your city instead.'; },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
  );
}

/* ---------- Rendering ---------- */

/** Render the AI's plain-text answer: "- " lines become a list, the rest paragraphs. */
function renderRichText(container, text) {
  container.replaceChildren();
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\*\*/g, '').trim();
    if (!line) { list = null; continue; }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!list) { list = el('ul'); container.append(list); }
      list.append(el('li', { text: bullet[1] }));
    } else {
      list = null;
      container.append(el('p', { text: line }));
    }
  }
}

function renderAir({ location, air }) {
  const { naqi } = air;
  const badge = $('aqi-badge');
  $('aqi-place').textContent = location.label || 'Your location';
  $('aqi-value').textContent = naqi.aqi ?? '–';
  $('aqi-label').textContent = naqi.category ? `${naqi.category.label}` : 'Data unavailable';
  $('aqi-health').textContent = naqi.category
    ? `${naqi.category.health}${naqi.dominantLabel ? ` Main pollutant: ${naqi.dominantLabel}.` : ''}`
    : '';
  if (naqi.category) {
    badge.style.setProperty('background', naqi.category.color);
    badge.style.setProperty('border-color', naqi.category.color);
    badge.style.setProperty('color', DARK_TEXT_CATEGORIES.has(naqi.category.key) ? '#111' : '#fff');
  }
  badge.setAttribute('aria-label', `National AQI ${naqi.aqi ?? 'unknown'}, ${naqi.category?.label ?? 'unknown'}`);

  const rows = POLLUTANTS
    .filter(([key]) => air.pollutants[key] !== null && air.pollutants[key] !== undefined)
    .map(([key, label]) => el('tr', {}, [
      el('th', { text: label, attrs: { scope: 'row' } }),
      el('td', { text: `${air.pollutants[key]} µg/m³` }),
      el('td', { text: String(naqi.subIndices[key] ?? '–') }),
    ]));
  $('pollutant-rows').replaceChildren(...rows);
  $('aqi-updated').textContent = air.updatedAt
    ? `Reading for ${air.updatedAt.replace('T', ' ')} (${air.timezone}). US AQI for reference: ${air.usAqi ?? '–'}.`
    : '';
}

function renderWindow(window) {
  if (!window) {
    $('window-time').textContent = 'Not available';
    $('window-detail').textContent = 'Forecast data is missing for this location right now.';
    $('window-worst').textContent = '';
    return;
  }
  $('window-time').textContent = `${window.start} – ${window.end} ${window.day}`;
  $('window-detail').textContent = `PM2.5 around ${window.avgPm25} µg/m³ (${window.category}). Best time for errands, a walk or airing out the house.`;
  $('window-meter').style.setProperty('width', `${window.reductionPercent}%`);
  $('window-worst').textContent = `That is ${window.reductionPercent}% cleaner than the worst hour (${window.worst.time} ${window.worst.day}, PM2.5 ${window.worst.pm25}).`;
}

function renderImpact(commute) {
  const body = $('impact-body');
  body.replaceChildren();
  if (commute.currentKgPerWeek === 0 && commute.alternatives.length === 0) {
    body.append(el('p', { text: 'Your commute produces almost no tailpipe emissions. Nice work — you are already part of the solution.' }));
    return;
  }
  const stats = [el('div', { className: 'stat' }, [
    el('strong', { text: `${commute.currentKgPerWeek} kg` }),
    el('span', { text: 'CO₂ per week today' }),
  ])];
  for (const alt of commute.alternatives.slice(0, 3)) {
    stats.push(el('div', { className: 'stat' }, [
      el('strong', { text: `−${alt.savedKgPerWeek} kg` }),
      el('span', { text: `per week with ${alt.label.toLowerCase()} (${alt.percentLess}% less, ~${alt.savedKgPerYear} kg a year)` }),
    ]));
  }
  body.append(el('div', { className: 'impact-stats' }, stats));
}

function renderPlan(plan) {
  const container = $('plan-sections');
  container.replaceChildren();
  for (const section of plan.sections) {
    const headingId = `section-${section.id}`;
    const list = el('ul', { className: 'plan-list' });
    for (const entry of section.items) {
      const children = [
        el('span', { className: 'priority', text: `${entry.priority} priority`, attrs: { 'data-level': entry.priority } }),
        el('h4', { text: entry.title }),
        el('p', { text: entry.detail }),
      ];
      if (entry.impact) children.push(el('p', { className: 'impact', text: `Impact: ${entry.impact}` }));
      list.append(el('li', { className: 'plan-item', attrs: { 'data-priority': entry.priority } }, children));
    }
    container.append(el('article', { className: 'card plan-section', attrs: { 'aria-labelledby': headingId } }, [
      el('h3', { text: section.title, attrs: { id: headingId } }),
      list,
    ]));
  }
}

function renderResults(data) {
  renderAir(data);
  renderWindow(data.window);
  $('risk-line').textContent = data.plan.headline;
  renderRichText($('summary-text'), data.summary.text);
  state.lastSummary = `${data.plan.headline} ${data.summary.text.replace(/^[-*•]\s+/gm, '')}`;
  $('summary-source').textContent = data.summary.source === 'gemini'
    ? 'Explained by Google Gemini using the live readings above.'
    : 'Generated from AirSathi’s built-in rules.';
  renderImpact(data.plan.commute);
  renderPlan(data.plan);
}

/* ---------- Actions ---------- */

async function submitPlan(event) {
  event.preventDefault();
  const errorBox = $('form-error');
  const button = $('submit-plan');
  const results = $('results');
  errorBox.hidden = true;

  if (!state.location) {
    errorBox.textContent = 'Please choose your location first — search for a city or use your current location.';
    errorBox.hidden = false;
    $('city').focus();
    return;
  }

  const profile = readProfile();
  saveProfile(profile);
  button.disabled = true;
  button.textContent = 'Building your plan…';
  results.setAttribute('aria-busy', 'true');

  try {
    let data;
    try {
      state.air = null;
      data = await api('/api/plan', { method: 'POST', body: { location: state.location, profile } });
    } catch (error) {
      if (error.code !== 'UPSTREAM_UNAVAILABLE') throw error;
      state.air = await fetchAirInBrowser(state.location);
      data = await api('/api/plan', { method: 'POST', body: { location: state.location, profile, air: state.air } });
    }
    renderResults(data);
    results.hidden = false;
    results.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    $('aqi-heading').setAttribute('tabindex', '-1');
    $('aqi-heading').focus({ preventScroll: true });
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Get my clean-air plan';
    results.setAttribute('aria-busy', 'false');
  }
}

async function ask(question) {
  const log = $('chat-log');
  const input = $('question');
  const trimmed = question.trim();
  if (trimmed.length < 3 || !state.location) return;

  log.append(el('li', { className: 'from-user', text: trimmed }));
  const pending = el('li', { className: 'from-bot', text: 'Thinking…' });
  log.append(pending);
  input.value = '';

  try {
    const { answer } = await api('/api/chat', {
      method: 'POST',
      body: { location: state.location, profile: readProfile(), question: trimmed, ...(state.air ? { air: state.air } : {}) },
    });
    renderRichText(pending, answer);
  } catch (error) {
    pending.textContent = error.message;
  }
}

function toggleReadAloud() {
  const button = $('read-aloud');
  if (!('speechSynthesis' in window)) {
    button.disabled = true;
    button.textContent = 'Read aloud not supported';
    return;
  }
  if (speechSynthesis.speaking) {
    speechSynthesis.cancel();
    button.setAttribute('aria-pressed', 'false');
    return;
  }
  const utterance = new SpeechSynthesisUtterance(state.lastSummary);
  utterance.lang = SPEECH_LANG[$('language').value] || 'en-IN';
  utterance.rate = 0.95;
  utterance.onend = () => button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  speechSynthesis.speak(utterance);
}

function init() {
  $('search-city').addEventListener('click', searchCity);
  $('city').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); searchCity(); }
  });
  $('use-location').addEventListener('click', useMyLocation);
  $('plan-form').addEventListener('submit', submitPlan);
  $('chat-form').addEventListener('submit', (event) => { event.preventDefault(); ask($('question').value); });
  for (const chip of document.querySelectorAll('.chip-btn')) {
    chip.addEventListener('click', () => ask(chip.dataset.q));
  }
  $('read-aloud').addEventListener('click', toggleReadAloud);
  restoreProfile();
}

init();

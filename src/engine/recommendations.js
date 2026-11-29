import { compareCommute, MODE_LABELS } from './impact.js';

/**
 * Deterministic decision engine.
 *
 * Every recommendation is derived from (a) the live NAQI level, (b) the
 * cleanest-hour forecast and (c) the household profile. The AI layer only
 * explains and personalises this plan; it never invents the advice itself,
 * which keeps the guidance consistent, testable and safe.
 */

const RISK_LEVELS = ['low', 'low', 'moderate', 'high', 'very_high', 'severe'];
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
const SENSITIVE_GROUPS = ['children', 'elderly', 'pregnant', 'respiratory', 'cardiac'];
const OPEN_AIR_MODES = ['walk', 'cycle', 'two_wheeler'];

const item = (id, priority, title, detail, impact) => ({ id, priority, title, detail, ...(impact ? { impact } : {}) });
const byPriority = (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];

/**
 * Sensitive households react to pollution earlier, so we shift their
 * effective level up by one band (e.g. "Moderate" is treated like "Poor").
 */
export function assessRisk(level, household = []) {
  const sensitive = household.some((member) => SENSITIVE_GROUPS.includes(member));
  const effectiveLevel = Math.min(5, level + (sensitive ? 1 : 0));
  return { sensitive, effectiveLevel, riskLevel: RISK_LEVELS[effectiveLevel] };
}

function windowText(window) {
  return window ? `${window.start}–${window.end} ${window.day}` : null;
}

function routineItems({ level, effectiveLevel, window, profile }) {
  const items = [];
  const when = windowText(window);

  if (window) {
    items.push(item(
      'cleanest-window',
      effectiveLevel >= 3 ? 'high' : 'medium',
      `Cleanest air: ${when}`,
      `PM2.5 is forecast to average about ${window.avgPm25} µg/m³ then. Plan errands, school runs or a short walk for this slot.`,
      window.reductionPercent > 0
        ? `About ${window.reductionPercent}% less PM2.5 than the worst hour (${window.worst.time} ${window.worst.day}).`
        : null,
    ));
  }

  if (profile.outdoorExercise) {
    if (effectiveLevel >= 3) {
      items.push(item('exercise-indoors', 'high', 'Move your workout indoors today',
        'During exercise you breathe several times more air, so you inhale far more fine particles. Try yoga, skipping or stair climbing at home instead.',
        'Avoids the heaviest-breathing part of your day happening in polluted air.'));
    } else if (effectiveLevel === 2) {
      items.push(item('exercise-light', 'medium', 'Keep outdoor exercise light and short',
        when ? `If you go out, stick to ${when} and choose parks away from main roads.` : 'Choose parks away from main roads and keep the pace easy.'));
    } else {
      items.push(item('exercise-ok', 'low', 'Good day to exercise outdoors',
        when ? `Air is reasonable. The best slot is ${when}.` : 'Air is reasonable — enjoy it.'));
    }
  }

  if (level >= 3 || (effectiveLevel >= 3 && level >= 2)) {
    items.push(item('mask', 'high', 'Wear a well-fitted N95 / FFP2 mask outside',
      'Cloth and surgical masks let most fine particles through. Pinch the nose clip and check for air leaks around the edges.',
      'A sealed N95 can filter up to 95% of fine particles.'));
  }

  const { household } = profile;
  if (household.includes('children') && effectiveLevel >= 3) {
    items.push(item('children', 'high', 'Keep kids’ playtime indoors',
      'Children breathe faster and are closer to traffic exhaust. Ask the school whether outdoor assembly and sports are being moved inside.'));
  }
  if ((household.includes('respiratory') || household.includes('cardiac')) && effectiveLevel >= 2) {
    items.push(item('medical', 'high', 'Keep inhalers and medicines within reach',
      'Follow the action plan your doctor gave you. Breathlessness, chest tightness or chest pain that does not settle needs medical attention — call 108 in an emergency.'));
  }
  if (household.includes('elderly') && effectiveLevel >= 3) {
    items.push(item('elderly', 'medium', 'Swap the morning walk for an indoor routine',
      when ? `Smog often lingers in the early morning. If a walk is important, go during ${when}.` : 'Smog often lingers in the early morning; walk indoors or in a mall instead.'));
  }
  if (household.includes('pregnant') && effectiveLevel >= 3) {
    items.push(item('pregnant', 'high', 'Limit time near traffic',
      'Long exposure to fine particles during pregnancy is linked to lower birth weight. Prefer indoor routes and a filtered room for rest.'));
  }

  return items;
}

function commuteItems({ level, profile }) {
  const items = [];
  const comparison = compareCommute(profile);
  const modeLabel = MODE_LABELS[profile.commuteMode];

  if (profile.commuteMode === 'wfh') {
    items.push(item('wfh', 'low', 'Working from home keeps your commute emissions at zero',
      'On very poor days, nudge your team to allow flexible or remote work — every car off the road helps.'));
    return { items, comparison };
  }

  const [bestSwap, secondSwap] = comparison.alternatives;
  if (bestSwap) {
    const extra = secondSwap ? ` ${secondSwap.label} would save ${secondSwap.savedKgPerWeek} kg.` : '';
    items.push(item('commute-swap', comparison.currentKgPerWeek >= 5 ? 'high' : 'medium',
      `Swap ${modeLabel.toLowerCase()} for ${bestSwap.label.toLowerCase()} on some days`,
      `Your ${modeLabel.toLowerCase()} commute emits about ${comparison.currentKgPerWeek} kg CO₂ a week.${extra}`,
      `Save about ${bestSwap.savedKgPerWeek} kg CO₂ a week (${bestSwap.percentLess}% less, ~${bestSwap.savedKgPerYear} kg a year).`));
  }

  if (OPEN_AIR_MODES.includes(profile.commuteMode) && level >= 3) {
    items.push(item('commute-exposure', 'high', 'You breathe road air directly on this commute',
      'Today, prefer metro or a closed bus if you can. Otherwise wear an N95 and avoid the busiest junctions.'));
  }
  if (['car', 'cab'].includes(profile.commuteMode)) {
    items.push(item('car-recirculate', 'medium', 'Set the AC to recirculate in traffic',
      'Keeping windows up and air on recirculate cuts the exhaust you breathe in jams. Switch off the engine at long signals — idling adds pollution and wastes fuel.'));
  }
  return { items, comparison };
}

function homeItems({ level, effectiveLevel, window, profile }) {
  const items = [];
  const when = windowText(window);

  if (level >= 3) {
    items.push(item('ventilation', 'high', 'Keep windows shut, air out briefly at the right time',
      when ? `Open windows for 10–15 minutes during ${when} to let out cooking fumes and CO₂, then close them.` : 'Open windows for 10–15 minutes when the air looks clearest, then close them.',
      window?.reductionPercent ? `Brings in ~${window.reductionPercent}% less PM2.5 than airing out at ${window.worst.time}.` : null));
  } else {
    items.push(item('ventilation', 'low', 'Open windows for cross-ventilation',
      when ? `Best time to air out the house: ${when}.` : 'Fresh air helps clear indoor pollutants from cooking and cleaning.'));
  }

  if (profile.hasAirPurifier) {
    items.push(item('purifier', effectiveLevel >= 3 ? 'high' : 'medium', 'Run your purifier in the room you use most',
      'Close the door, run it on high for the first 30 minutes, then auto. A clogged HEPA filter stops working, so check it this month.'));
  } else if (effectiveLevel >= 3) {
    items.push(item('diy-filter', 'medium', 'No purifier? Make a box-fan filter',
      'Tape a MERV-13 (or HEPA-grade) filter to the back of a box or table fan. It costs a fraction of a purifier and works well for one closed room.',
      'Can noticeably lower PM2.5 in a closed bedroom overnight.'));
  }

  if (['biomass', 'kerosene'].includes(profile.cookingFuel)) {
    items.push(item('cooking-fuel', 'high', 'Cooking smoke is your biggest indoor risk',
      'Wood, dung and kerosene stoves release heavy smoke at face level. Cook near an open window or outside, and ask about an LPG connection under the PM Ujjwala Yojana.',
      'Switching to LPG or induction removes one of the largest sources of household PM2.5 in India.'));
  } else if (profile.cookingFuel === 'induction') {
    items.push(item('cooking-induction', 'low', 'Induction cooking is already a clean choice',
      'Still run the exhaust while frying or tempering — hot oil itself releases fine particles.'));
  } else {
    items.push(item('cooking-gas', 'medium', 'Run the chimney or exhaust while cooking',
      'Gas flames give off NO₂ and frying adds particles. Keep the exhaust on and for 10 minutes after.'));
  }

  if (profile.heating === 'coal_wood') {
    items.push(item('heating-coal', 'high', 'Never use an angithi or coal heater in a closed room',
      'Burning coal or wood indoors fills the room with smoke and can cause deadly carbon monoxide poisoning, especially at night. Use an electric heater instead.'));
  } else if (profile.heating === 'gas') {
    items.push(item('heating-gas', 'medium', 'Keep a little ventilation with gas heaters',
      'Gas heaters release NO₂ and CO. Leave a window slightly open and never sleep with one running.'));
  }

  if (profile.smokingIndoors) {
    items.push(item('smoking', 'high', 'Take smoking outside — or try to quit',
      'Indoor smoke can push PM2.5 inside a home far above outdoor smog levels and affects everyone in it. The national quitline is 1800-112-356.'));
  }

  if (effectiveLevel >= 2) {
    items.push(item('incense', 'medium', 'Skip incense, mosquito coils and candles for now',
      'They add fine particles indoors exactly when you are trying to keep them out.'));
    items.push(item('wet-clean', 'low', 'Wet-mop instead of sweeping',
      'Dry sweeping throws settled dust back into the air. Use a damp cloth for surfaces too.'));
  }

  items.push(item('plants-myth', 'low', 'Plants are nice — but they are not air purifiers',
    'You would need hundreds of plants to match one purifier. Rely on ventilation timing and filtration instead.'));

  return items;
}

function sustainableItems({ level, profile }) {
  const items = [
    item('no-burning', level >= 3 ? 'high' : 'medium', 'Don’t burn leaves or garbage — report it when you see it',
      'Open burning is a major winter smog source. Compost dry leaves or hand them to municipal collection, and report fires to your local pollution control board.'),
    item('errands', 'medium', 'Batch errands and shop locally on foot',
      'Several short car trips with a cold engine pollute more than one planned trip.'),
  ];
  if (['car', 'cab', 'two_wheeler'].includes(profile.commuteMode)) {
    items.push(item('vehicle-care', 'low', 'Keep your PUC valid and tyres inflated',
      'A well-tuned engine and correct tyre pressure burn less fuel and emit less.'));
  }
  items.push(item('festive', 'low', 'Celebrate with less smoke',
    'Choose community light shows or green crackers over regular firecrackers during festivals.'));
  return items;
}

/**
 * Build the full, prioritised action plan.
 * @param {{ naqi: ReturnType<import('./naqi.js').computeNaqi>, window: ReturnType<import('./forecast.js').findCleanestWindow>, profile: ReturnType<import('../validation.js').validateProfile> }} input
 */
export function buildPlan({ naqi, window, profile }) {
  const level = naqi?.category?.level ?? 0;
  const risk = assessRisk(level, profile.household);
  const context = { level, effectiveLevel: risk.effectiveLevel, window, profile };
  const commute = commuteItems(context);

  const sections = [
    { id: 'routine', title: 'Your day', items: routineItems(context).sort(byPriority) },
    { id: 'commute', title: 'Getting around', items: commute.items.sort(byPriority) },
    { id: 'home', title: 'Cleaner air at home', items: homeItems(context).sort(byPriority) },
    { id: 'sustainable', title: 'Cut emissions, not comfort', items: sustainableItems(context).sort(byPriority) },
  ].filter((section) => section.items.length > 0);

  const topActions = sections
    .flatMap((section) => section.items)
    .filter((entry) => entry.priority === 'high')
    .slice(0, 3)
    .map((entry) => entry.title);

  return {
    risk,
    headline: naqi?.category
      ? `Air is ${naqi.category.label.toLowerCase()} (NAQI ${naqi.aqi}). Risk for your household: ${risk.riskLevel.replace('_', ' ')}.`
      : 'Live air-quality data is unavailable right now.',
    topActions,
    commute: commute.comparison,
    sections,
  };
}

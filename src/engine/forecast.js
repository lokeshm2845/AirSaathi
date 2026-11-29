import { subIndex, categoryFor } from './naqi.js';

const hourOf = (isoLocal) => Number.parseInt(isoLocal.slice(11, 13), 10);
const dateOf = (isoLocal) => isoLocal.slice(0, 10);
const clock = (isoLocal) => `${isoLocal.slice(11, 13)}:00`;

/**
 * Find the cleanest daytime window in the next ~24 hours.
 *
 * Times are Open-Meteo "local" ISO strings (YYYY-MM-DDTHH:MM), so plain
 * string comparison is chronological and we avoid timezone conversions.
 *
 * @param {{ time: string, pm2_5: number|null }[]} hourly
 * @param {{ fromTime: string, horizonHours?: number, windowSize?: number, dayStart?: number, dayEnd?: number }} options
 */
export function findCleanestWindow(
  hourly,
  { fromTime, horizonHours = 24, windowSize = 2, dayStart = 6, dayEnd = 21 },
) {
  if (!Array.isArray(hourly) || !fromTime) return null;

  const fromHour = fromTime.slice(0, 13);
  const upcoming = hourly
    .filter((h) => h && typeof h.time === 'string' && h.time.slice(0, 13) >= fromHour)
    .filter((h) => typeof h.pm2_5 === 'number' && Number.isFinite(h.pm2_5))
    .slice(0, horizonHours);

  if (upcoming.length === 0) return null;

  const worst = upcoming.reduce((a, b) => (b.pm2_5 > a.pm2_5 ? b : a));

  let best = null;
  for (let i = 0; i + windowSize <= upcoming.length; i += 1) {
    const slice = upcoming.slice(i, i + windowSize);
    const inDaylight = slice.every((h) => hourOf(h.time) >= dayStart && hourOf(h.time) < dayEnd);
    const contiguous = slice.every((h, k) => k === 0 || hourOf(h.time) === (hourOf(slice[k - 1].time) + 1) % 24);
    if (!inDaylight || !contiguous) continue;

    const avg = slice.reduce((sum, h) => sum + h.pm2_5, 0) / slice.length;
    if (!best || avg < best.avg) best = { slice, avg };
  }

  if (!best) return null;

  const first = best.slice[0];
  const last = best.slice[best.slice.length - 1];
  const endHour = (hourOf(last.time) + 1) % 24;
  const avgPm25 = Math.round(best.avg);
  const index = subIndex('pm2_5', avgPm25);
  const reductionPercent = worst.pm2_5 > 0
    ? Math.max(0, Math.round((1 - best.avg / worst.pm2_5) * 100))
    : 0;

  return {
    day: dateOf(first.time) === dateOf(fromTime) ? 'today' : 'tomorrow',
    start: clock(first.time),
    end: `${String(endHour).padStart(2, '0')}:00`,
    avgPm25,
    pm25Index: index,
    category: categoryFor(index)?.label ?? null,
    worst: {
      day: dateOf(worst.time) === dateOf(fromTime) ? 'today' : 'tomorrow',
      time: clock(worst.time),
      pm25: Math.round(worst.pm2_5),
    },
    reductionPercent,
  };
}

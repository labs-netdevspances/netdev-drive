// All dates are handled as calendar days in UTC ("YYYY-MM-DD") to avoid
// timezone surprises between a laptop and a server running in UTC on AWS.

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || toISODate(date) !== value ? null : date;
}

export const toISODate = (date) => date.toISOString().slice(0, 10);

export const todayISO = () => toISODate(new Date());

export function addDays(iso, days) {
  const date = parseDate(iso);
  return date ? toISODate(new Date(date.getTime() + days * DAY_MS)) : null;
}

export function daysBetween(fromIso, toIso) {
  const from = parseDate(fromIso);
  const to = parseDate(toIso);
  if (!from || !to) return null;
  return Math.round((to - from) / DAY_MS);
}

// Return day is exclusive: a car returned on the 10th can be picked up on the 10th.
export const rangesOverlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

export function formatDate(iso) {
  const date = parseDate(iso);
  if (!date) return iso;
  return date.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

// Calendar-date maths for workflow due dates. Dates are bare YYYY-MM-DD strings (no time,
// no zone) and arithmetic runs in UTC, so a due date never shifts across DST changes or
// the viewer's timezone, and month/year boundaries roll over correctly.

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_ONLY_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** `date` + `days` (may be negative), as YYYY-MM-DD. Throws on an invalid date. */
export function addDays(date: string, days: number): string {
  if (!isDateOnly(date)) throw new Error(`Not a calendar date: ${date}`);
  if (!Number.isInteger(days)) throw new Error(`Day offset must be a whole number: ${days}`);
  const [y, m, d] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS);
  return shifted.toISOString().slice(0, 10);
}

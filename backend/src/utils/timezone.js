/**
 * Timezone helpers built on Intl (no extra dependency).
 *
 * Every "day" in the system (slot generation, queue day, "today") is defined in
 * the *organization's* timezone, never the server's. The server (e.g. Render)
 * runs in UTC while users don't, so using server-local midnight shifted slot
 * times and queue days by hours.
 */

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function getParts(utcMs, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** Offset (local - UTC) in ms of `tz` at the instant `utcMs`. */
function offsetMs(utcMs, tz) {
  const p = getParts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The UTC instant at which the wall clock in `tz` reads y-m-d h:mi. */
function zonedTimeToUtc(year, month, day, hour, minute, tz) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetMs(guess, tz);
  return new Date(guess - offsetMs(first, tz));
}

/** 'YYYY-MM-DD' for the given instant as seen in `tz`. */
function localDateString(date, tz) {
  const p = getParts(new Date(date).getTime(), tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * UTC instant of local midnight in `tz`. `input` is either a 'YYYY-MM-DD'
 * string (that calendar day) or anything Date-parsable (the day containing it).
 */
function startOfZonedDay(input, tz = DEFAULT_TIMEZONE) {
  let ymd;
  if (typeof input === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
      if (!isValidDateString(input)) throw new RangeError('Date must be a real date in YYYY-MM-DD format');
      ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
    } else {
      const instant = new Date(input);
      if (Number.isNaN(instant.getTime())) throw new RangeError('Date must be a valid date');
      ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDateString(instant, tz));
    }
  } else {
    ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDateString(input || new Date(), tz));
  }
  return zonedTimeToUtc(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]), 0, 0, tz);
}

/** UTC instant of the next local midnight after the day starting at `dayStart`. */
function startOfNextZonedDay(dayStart, tz = DEFAULT_TIMEZONE) {
  const [y, m, d] = localDateString(dayStart, tz).split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, tz);
}

/** Human-readable local time, e.g. '2026-12-23 14:30'. */
function formatLocal(date, tz = DEFAULT_TIMEZONE) {
  const p = getParts(new Date(date).getTime(), tz);
  const pad = (n) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

module.exports = {
  DEFAULT_TIMEZONE,
  isValidTimeZone,
  isValidDateString,
  zonedTimeToUtc,
  localDateString,
  startOfZonedDay,
  startOfNextZonedDay,
  formatLocal,
};

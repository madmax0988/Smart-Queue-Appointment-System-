const AppError = require('../utils/AppError');
const { localDateString, DEFAULT_TIMEZONE } = require('../utils/timezone');
const { computeAverageWaitMinutes } = require('./waitTime.service');

const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Appointment statuses grouped into the four buckets the dashboard shows.
const BUCKET = {
  PENDING: 'booked',
  CONFIRMED: 'booked',
  RESCHEDULED: 'booked',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  NO_SHOW: 'noShow',
};

const toUtcMs = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtcMs = (ms) => new Date(ms).toISOString().slice(0, 10);

function addDays(ymd, n) {
  return fromUtcMs(toUtcMs(ymd) + n * 86400000);
}

/** Validates ?from=&to= (YYYY-MM-DD, inclusive); defaults to the last 30 days. */
function resolveRange({ from, to } = {}, now = new Date(), tz = DEFAULT_TIMEZONE) {
  for (const [name, v] of [['from', from], ['to', to]]) {
    if (v !== undefined && (!DATE_RE.test(v) || Number.isNaN(toUtcMs(v)) || fromUtcMs(toUtcMs(v)) !== v)) {
      throw new AppError(`"${name}" must be a real date in YYYY-MM-DD format`, 422);
    }
  }
  const end = to || (from && from > localDateString(now, tz) ? from : localDateString(now, tz));
  const start = from || addDays(end, -(DEFAULT_RANGE_DAYS - 1));
  if (start > end) throw new AppError('"from" must not be after "to"', 422);
  const days = (toUtcMs(end) - toUtcMs(start)) / 86400000 + 1;
  if (days > MAX_RANGE_DAYS) throw new AppError(`Date range is limited to ${MAX_RANGE_DAYS} days`, 422);
  return { from: start, to: end, days };
}

/**
 * Pure aggregation. `rows`: [{ serviceId, status, slotStart, calledAt, queueStatus }].
 * `services`: { [id]: { name, timezone } }. Days are the *organization's* local
 * calendar days, and every day in the range is present (zero-filled).
 */
function buildAnalytics(rows, services, range) {
  const daily = new Map();
  for (let i = 0; i < range.days; i += 1) {
    daily.set(addDays(range.from, i), { date: addDays(range.from, i), booked: 0, completed: 0, cancelled: 0, noShow: 0, total: 0 });
  }

  const totals = { booked: 0, completed: 0, cancelled: 0, noShow: 0 };
  const perService = new Map();
  const waits = [];

  for (const row of rows) {
    const bucket = BUCKET[row.status];
    const svc = services[row.serviceId];
    if (!bucket || !svc) continue;

    totals[bucket] += 1;
    const day = daily.get(localDateString(row.slotStart, svc.timezone));
    if (day) {
      day[bucket] += 1;
      day.total += 1;
    }

    if (!perService.has(row.serviceId)) {
      perService.set(row.serviceId, { serviceId: row.serviceId, name: svc.name, total: 0, booked: 0, completed: 0, cancelled: 0, noShow: 0 });
    }
    const s = perService.get(row.serviceId);
    s.total += 1;
    s[bucket] += 1;

    if (row.queueStatus === 'COMPLETED' && row.calledAt) waits.push({ calledAt: row.calledAt, slotStart: row.slotStart });
  }

  const total = totals.booked + totals.completed + totals.cancelled + totals.noShow;
  const handled = totals.completed + totals.noShow;
  const pct = (num, den) => (den ? Math.round((num / den) * 100) : 0);

  return {
    range: { from: range.from, to: range.to },
    totalAppointments: total,
    ...totals,
    completionRate: pct(totals.completed, total),
    noShowRate: pct(totals.noShow, handled),
    cancellationRate: pct(totals.cancelled, total),
    avgWaitMinutes: computeAverageWaitMinutes(waits),
    daily: [...daily.values()],
    byService: [...perService.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}

module.exports = { resolveRange, buildAnalytics, addDays, MAX_RANGE_DAYS, BUCKET };

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');
const { resolveRange, buildAnalytics } = require('../src/services/analytics.service');

describe('resolveRange', () => {
  const now = new Date('2026-12-22T10:00:00Z'); // 15:30 in Kolkata, same day

  it('defaults to the last 30 days ending today (in the given timezone)', () => {
    expect(resolveRange({}, now, 'Asia/Kolkata')).toEqual({ from: '2026-11-23', to: '2026-12-22', days: 30 });
  });

  it('uses the timezone for "today" near midnight', () => {
    const late = new Date('2026-12-22T20:00:00Z'); // already 23 Dec in Kolkata
    expect(resolveRange({}, late, 'Asia/Kolkata').to).toBe('2026-12-23');
    expect(resolveRange({}, late, 'America/New_York').to).toBe('2026-12-22');
  });

  it('accepts an explicit inclusive range', () => {
    expect(resolveRange({ from: '2026-12-01', to: '2026-12-07' }, now)).toEqual({ from: '2026-12-01', to: '2026-12-07', days: 7 });
  });

  it.each([
    [{ from: '2026-12-10', to: '2026-12-01' }, /must not be after/],
    [{ from: '12/01/2026' }, /YYYY-MM-DD/],
    [{ to: '2026-02-30' }, /real date/],
    [{ from: '2024-01-01', to: '2026-01-01' }, /limited to 366/],
  ])('rejects %j', (q, msg) => {
    expect(() => resolveRange(q, now)).toThrow(msg);
  });
});

describe('buildAnalytics', () => {
  const services = {
    a: { name: 'Alpha', timezone: 'Asia/Kolkata' },
    b: { name: 'Beta', timezone: 'America/New_York' },
  };
  const range = { from: '2026-12-01', to: '2026-12-03', days: 3 };
  const row = (serviceId, status, slotStart, extra = {}) => ({ serviceId, status, slotStart: new Date(slotStart), calledAt: null, queueStatus: null, ...extra });

  it('zero-fills every day and counts statuses into buckets', () => {
    const r = buildAnalytics(
      [row('a', 'COMPLETED', '2026-12-01T05:00:00Z'), row('a', 'CONFIRMED', '2026-12-01T06:00:00Z'), row('a', 'CANCELLED', '2026-12-03T05:00:00Z'), row('a', 'NO_SHOW', '2026-12-03T06:00:00Z')],
      services,
      range
    );
    expect(r.daily.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(r.daily[1]).toMatchObject({ total: 0, completed: 0 });
    expect(r.daily[0]).toMatchObject({ completed: 1, booked: 1, total: 2 });
    expect(r).toMatchObject({ totalAppointments: 4, completed: 1, booked: 1, cancelled: 1, noShow: 1 });
    expect(r.completionRate).toBe(25);
    expect(r.noShowRate).toBe(50); // of handled (completed + no-show)
    expect(r.cancellationRate).toBe(25);
  });

  it('buckets by each organization\'s local day, not UTC', () => {
    // 2026-12-01T19:00Z is 2 Dec 00:30 in Kolkata but 1 Dec 14:00 in New York.
    const r = buildAnalytics([row('a', 'CONFIRMED', '2026-12-01T19:00:00Z'), row('b', 'CONFIRMED', '2026-12-01T19:00:00Z')], services, range);
    expect(r.daily[0].total).toBe(1); // New York's
    expect(r.daily[1].total).toBe(1); // Kolkata's
  });

  it('breaks down per service, busiest first', () => {
    const r = buildAnalytics([row('b', 'COMPLETED', '2026-12-02T17:00:00Z'), row('a', 'COMPLETED', '2026-12-02T05:00:00Z'), row('a', 'CANCELLED', '2026-12-02T06:00:00Z')], services, range);
    expect(r.byService.map((s) => [s.name, s.total, s.completed, s.cancelled])).toEqual([['Alpha', 2, 1, 1], ['Beta', 1, 1, 0]]);
  });

  it('averages wait over completed queue entries only', () => {
    const slot = '2026-12-02T05:00:00Z';
    const r = buildAnalytics(
      [
        row('a', 'COMPLETED', slot, { calledAt: new Date('2026-12-02T05:10:00Z'), queueStatus: 'COMPLETED' }),
        row('a', 'COMPLETED', slot, { calledAt: new Date('2026-12-02T05:20:00Z'), queueStatus: 'COMPLETED' }),
        row('a', 'NO_SHOW', slot, { calledAt: new Date('2026-12-02T09:00:00Z'), queueStatus: 'NO_SHOW' }),
      ],
      services,
      range
    );
    expect(r.avgWaitMinutes).toBe(15);
  });

  it('is all zeros (not NaN) for an empty range', () => {
    const r = buildAnalytics([], services, range);
    expect(r).toMatchObject({ totalAppointments: 0, completionRate: 0, noShowRate: 0, avgWaitMinutes: 0, byService: [] });
    expect(r.daily).toHaveLength(3);
  });
});

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('GET /admin/analytics', () => {
  const stamp = Date.now();
  let admin, customer, orgA, orgB, svcA, svcB;
  const get = (qs = '', user = admin) => request(app).get(`/api/admin/analytics${qs}`).set({ Authorization: `Bearer ${signAccessToken(user)}` });

  const book = async (service, startIso, status, queue) => {
    const start = new Date(startIso);
    const slot = await prisma.appointmentSlot.create({ data: { serviceId: service.id, startTime: start, endTime: new Date(start.getTime() + 600_000), capacity: 5 } });
    const appt = await prisma.appointment.create({ data: { userId: customer.id, serviceId: service.id, slotId: slot.id, status } });
    if (queue) {
      const q = await prisma.queue.upsert({
        where: { serviceId_queueDate: { serviceId: service.id, queueDate: new Date(startIso.slice(0, 10) + 'T00:00:00Z') } },
        create: { serviceId: service.id, queueDate: new Date(startIso.slice(0, 10) + 'T00:00:00Z') },
        update: {},
      });
      await prisma.queueEntry.create({ data: { queueId: q.id, appointmentId: appt.id, tokenNumber: Math.floor(Math.random() * 1e6), tokenLabel: 'T', position: 1, ...queue } });
    }
    return appt;
  };

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (n, role) => prisma.user.create({ data: { name: n, email: `${n}-${stamp}@test.dev`, passwordHash, role } });
    admin = await mk('an-admin', 'ADMIN');
    customer = await mk('an-cust', 'CUSTOMER');
    orgA = await prisma.organization.create({ data: { name: `AN A ${stamp}`, timezone: 'Asia/Kolkata' } });
    orgB = await prisma.organization.create({ data: { name: `AN B ${stamp}`, timezone: 'America/New_York' } });
    svcA = await prisma.service.create({ data: { organizationId: orgA.id, name: 'An Alpha' } });
    svcB = await prisma.service.create({ data: { organizationId: orgB.id, name: 'An Beta' } });

    await book(svcA, '2030-03-10T05:00:00Z', 'COMPLETED', { status: 'COMPLETED', calledAt: new Date('2030-03-10T05:12:00Z') });
    await book(svcA, '2030-03-10T06:00:00Z', 'NO_SHOW', { status: 'NO_SHOW' });
    await book(svcA, '2030-03-11T05:00:00Z', 'CANCELLED');
    // 2030-03-10T19:30Z is 11 Mar 01:00 in Kolkata: must land on the 11th for orgA.
    await book(svcA, '2030-03-10T19:30:00Z', 'CONFIRMED');
    await book(svcB, '2030-03-10T15:00:00Z', 'COMPLETED');
    await book(svcA, '2030-04-20T05:00:00Z', 'COMPLETED'); // outside the range below
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { name: { endsWith: String(stamp) } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('is admin-only', async () => {
    expect((await get('', customer)).status).toBe(403);
    expect((await request(app).get('/api/admin/analytics')).status).toBe(401);
  });

  it('filters by organization and date range, bucketing in the org timezone', async () => {
    const res = await get(`?organizationId=${orgA.id}&from=2030-03-09&to=2030-03-12`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.range).toEqual({ from: '2030-03-09', to: '2030-03-12' });
    expect(d).toMatchObject({ totalAppointments: 4, completed: 1, noShow: 1, cancelled: 1, booked: 1, avgWaitMinutes: 12 });
    const byDate = Object.fromEntries(d.daily.map((x) => [x.date, x.total]));
    expect(byDate).toEqual({ '2030-03-09': 0, '2030-03-10': 2, '2030-03-11': 2, '2030-03-12': 0 });
    expect(d.byService).toHaveLength(1);
    expect(d.byService[0].name).toBe('An Alpha');
  });

  it('includes every organization when none is chosen', async () => {
    const d = (await get('?from=2030-03-09&to=2030-03-12')).body.data;
    expect(d.totalAppointments).toBeGreaterThanOrEqual(5);
    expect(d.byService.map((s) => s.name)).toEqual(expect.arrayContaining(['An Alpha', 'An Beta']));
  });

  it('excludes appointments outside the range', async () => {
    const d = (await get(`?organizationId=${orgA.id}&from=2030-04-01&to=2030-04-30`)).body.data;
    expect(d.totalAppointments).toBe(1);
    const none = (await get(`?organizationId=${orgA.id}&from=2031-01-01&to=2031-01-31`)).body.data;
    expect(none.totalAppointments).toBe(0);
    expect(none.daily).toHaveLength(31);
  });

  it('returns clear errors for bad input', async () => {
    expect((await get('?from=2030-03-12&to=2030-03-01')).status).toBe(422);
    expect((await get('?from=banana')).status).toBe(422);
    expect((await get(`?organizationId=00000000-0000-4000-8000-000000000000`)).status).toBe(404);
  });
});

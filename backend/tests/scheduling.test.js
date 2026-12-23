/**
 * Integration test (needs DATABASE_URL + migrations). Covers organization-local
 * slot days, refusing past slots, and serving customers by slot time.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');
const { getOrCreateQueue } = require('../src/services/queue.service');
const { zonedTimeToUtc, localDateString, startOfZonedDay } = require('../src/utils/timezone');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Scheduling', () => {
  const stamp = Date.now();
  const TZ = 'Asia/Kolkata';
  let admin, staff, custEarly, custLate, orgIst, orgNy, svcIst, svcNy, svcOrder;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (name, role) => prisma.user.create({ data: { name, email: `${name}-${stamp}@test.dev`, passwordHash, role } });
    [admin, staff, custEarly, custLate] = await Promise.all([
      mk('sch-admin', 'ADMIN'), mk('sch-staff', 'STAFF'), mk('sch-early', 'CUSTOMER'), mk('sch-late', 'CUSTOMER'),
    ]);
    orgIst = await prisma.organization.create({ data: { name: `Sch IST ${stamp}`, timezone: TZ } });
    orgNy = await prisma.organization.create({ data: { name: `Sch NY ${stamp}`, timezone: 'America/New_York' } });
    svcIst = await prisma.service.create({ data: { organizationId: orgIst.id, name: 'IST svc', durationMinutes: 60 } });
    svcNy = await prisma.service.create({ data: { organizationId: orgNy.id, name: 'NY svc', durationMinutes: 60 } });
    svcOrder = await prisma.service.create({ data: { organizationId: orgIst.id, name: 'Order svc', durationMinutes: 10 } });
    await prisma.staffAssignment.create({ data: { staffId: staff.id, serviceId: svcOrder.id } });
  });

  afterAll(async () => {
    // Also removes any org a failing assertion may have let through (e.g. the bad-timezone one).
    await prisma.organization.deleteMany({ where: { OR: [{ id: { in: [orgIst.id, orgNy.id] } }, { name: { endsWith: String(stamp) } }] } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('generates slots in the organization timezone, not the server timezone', async () => {
    const publicDate = localDateString(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000), TZ);
    const ist = await request(app).get('/api/slots').query({ serviceId: svcIst.id, date: publicDate });
    expect(ist.status).toBe(200);
    expect(ist.body.data).toHaveLength(8); // 09:00-17:00, 60 min
    expect(ist.body.data[0].startTime).toBe(`${publicDate}T03:30:00.000Z`); // 09:00 IST
    expect(ist.body.meta.timezone).toBe(TZ);

    const ny = await request(app).get('/api/slots').query({ serviceId: svcNy.id, date: publicDate });
    expect(ny.status).toBe(200);
    const nyLocalStart = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ny.body.data[0].startTime));
    const nyLocalValues = Object.fromEntries(nyLocalStart.map(({ type, value }) => [type, value]));
    expect(`${nyLocalValues.year}-${nyLocalValues.month}-${nyLocalValues.day} ${nyLocalValues.hour}:${nyLocalValues.minute}`)
      .toBe(`${publicDate} 09:00`);
  });

  it('admin slot generation honours the organization timezone and validates hours', async () => {
    const res = await request(app)
      .post('/api/slots/generate')
      .set(auth(admin))
      .send({ serviceId: svcNy.id, date: '2030-02-20', startHour: 10, endHour: 12 });
    expect(res.status).toBe(201);
    expect(res.body.data).toHaveLength(2);
    expect(new Date(res.body.data[0].startTime).toISOString()).toBe('2030-02-20T15:00:00.000Z'); // 10:00 EST

    const bad = await request(app)
      .post('/api/slots/generate')
      .set(auth(admin))
      .send({ serviceId: svcNy.id, date: '2030-02-20', startHour: 12, endHour: 10 });
    expect(bad.status).toBe(400);
  });

  it('rejects an invalid timezone on organizations', async () => {
    const res = await request(app)
      .post('/api/organizations')
      .set(auth(admin))
      .send({ name: `Bad TZ ${stamp}`, timezone: 'Mars/Olympus' });
    expect(res.status).toBe(422);
  });

  it('refuses to book (and reschedule into) a slot that has already ended', async () => {
    const past = new Date(Date.now() - 2 * 3600_000);
    const pastSlot = await prisma.appointmentSlot.create({
      data: { serviceId: svcIst.id, startTime: past, endTime: new Date(past.getTime() + 600_000), capacity: 5 },
    });
    const res = await request(app).post('/api/appointments').set(auth(custEarly)).send({ serviceId: svcIst.id, slotId: pastSlot.id });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/passed/i);
    const after = await prisma.appointmentSlot.findUnique({ where: { id: pastSlot.id } });
    expect(after.bookedCount).toBe(0);

    const list = await request(app).get('/api/slots').query({ serviceId: svcIst.id, date: localDateString(past, TZ) });
    const listed = list.body.data.find((s) => s.id === pastSlot.id);
    expect(listed.isPast).toBe(true);
    expect(listed.availableCapacity).toBe(0);
  });

  it('serves customers by slot time, not by booking order, and reports honest waits', async () => {
    // Today in the org's timezone. Slots/appointments are created directly so the
    // test doesn't depend on what time of day it runs (booking a past slot is rejected).
    const today = localDateString(new Date(), TZ);
    const [y, m, d] = today.split('-').map(Number);
    const mkSlot = (hour) =>
      prisma.appointmentSlot.create({
        data: {
          serviceId: svcOrder.id,
          startTime: zonedTimeToUtc(y, m, d, hour, 0, TZ),
          endTime: zonedTimeToUtc(y, m, d, hour, 10, TZ),
          capacity: 1,
          bookedCount: 1,
        },
      });
    const lateSlot = await mkSlot(16);
    const earlySlot = await mkSlot(9);

    const queue = await getOrCreateQueue(prisma, svcOrder.id, new Date(), TZ);
    expect(queue.queueDate.toISOString()).toBe(startOfZonedDay(today, TZ).toISOString());

    // The 4 pm customer books first (token A-1), the 9 am customer second (A-2).
    const apptLate = await prisma.appointment.create({ data: { userId: custLate.id, serviceId: svcOrder.id, slotId: lateSlot.id } });
    const apptEarly = await prisma.appointment.create({ data: { userId: custEarly.id, serviceId: svcOrder.id, slotId: earlySlot.id } });
    await prisma.queueEntry.create({ data: { queueId: queue.id, appointmentId: apptLate.id, tokenNumber: 1, tokenLabel: 'A-1', position: 1 } });
    await prisma.queueEntry.create({ data: { queueId: queue.id, appointmentId: apptEarly.id, tokenNumber: 2, tokenLabel: 'A-2', position: 2 } });
    await prisma.queue.update({ where: { id: queue.id }, data: { lastToken: 2 } });

    const snap = await request(app).get(`/api/queues/service/${svcOrder.id}`).set(auth(staff)); // queues are no longer public
    expect(snap.body.data.entries.map((e) => e.tokenLabel)).toEqual(['A-2', 'A-1']);
    expect(snap.body.data.entries[0].estimatedWaitMinutes).toBe(0); // first, nobody in service
    expect(snap.body.data.entries[1].estimatedWaitMinutes).toBe(10);

    const first = await request(app).patch(`/api/queues/service/${svcOrder.id}/next`).set(auth(staff));
    expect(first.status).toBe(200);
    expect(first.body.data.nowServing).toBe('A-2'); // 9 am customer, despite the later token

    const second = await request(app).patch(`/api/queues/service/${svcOrder.id}/next`).set(auth(staff));
    expect(second.body.data.nowServing).toBe('A-1');
  });
});

/**
 * Integration test (needs DATABASE_URL + migrations): staff Complete / No-show /
 * Skip / Return actions, the customer notifications they trigger, and the
 * staff-only snapshot detail.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');
const { getOrCreateQueue } = require('../src/services/queue.service');
const { DEFAULT_TIMEZONE } = require('../src/utils/timezone');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Staff queue actions', () => {
  const stamp = Date.now();
  let staff, custs, org, svc, queue, entries, appts, slots;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });
  const patch = (entryId, status) =>
    request(app).patch(`/api/queues/service/${svc.id}/entries/${entryId}`).set(auth(staff)).send({ status });
  const staffView = () => request(app).get(`/api/queues/service/${svc.id}`).set(auth(staff)).then((r) => r.body.data);

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (name, role) => prisma.user.create({ data: { name: `${name}-${stamp}`, email: `${name}-${stamp}@test.dev`, passwordHash, role } });
    staff = await mk('sa-staff', 'STAFF');
    custs = await Promise.all([mk('sa-c1', 'CUSTOMER'), mk('sa-c2', 'CUSTOMER'), mk('sa-c3', 'CUSTOMER')]);
    org = await prisma.organization.create({ data: { name: `Actions Org ${stamp}` } });
    svc = await prisma.service.create({ data: { organizationId: org.id, name: 'A svc', durationMinutes: 10 } });
    await prisma.staffAssignment.create({ data: { staffId: staff.id, serviceId: svc.id } });
    queue = await getOrCreateQueue(prisma, svc.id, new Date(), DEFAULT_TIMEZONE);

    entries = []; appts = []; slots = [];
    for (const [i, cust] of custs.entries()) {
      const start = new Date(Date.now() + (60 + i * 10) * 60000);
      const slot = await prisma.appointmentSlot.create({
        data: { serviceId: svc.id, startTime: start, endTime: new Date(start.getTime() + 600000), capacity: 1, bookedCount: 1 },
      });
      const appt = await prisma.appointment.create({ data: { userId: cust.id, serviceId: svc.id, slotId: slot.id } });
      const entry = await prisma.queueEntry.create({
        data: { queueId: queue.id, appointmentId: appt.id, tokenNumber: i + 1, tokenLabel: `A-${i + 1}`, position: i + 1 },
      });
      slots.push(slot); appts.push(appt); entries.push(entry);
    }
    await prisma.queue.update({ where: { id: queue.id }, data: { lastToken: 3 } });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: org.id } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('exposes the person being served (with id) to staff only', async () => {
    const next = await request(app).patch(`/api/queues/service/${svc.id}/next`).set(auth(staff));
    expect(next.body.data.nowServing).toBe('A-1');
    expect(next.body.data.nowServingEntry).toMatchObject({ id: entries[0].id, tokenLabel: 'A-1', customerName: expect.stringMatching(/^sa-c1-/) });

    const asCustomer = await request(app).get(`/api/queues/service/${svc.id}`).set(auth(custs[1]));
    expect(asCustomer.body.data.nowServing).toBe('A-1');
    expect(asCustomer.body.data.nowServingEntry).toBeUndefined();
    expect(asCustomer.body.data.skipped).toBeUndefined();
    expect(JSON.stringify(asCustomer.body)).not.toMatch(/sa-c\d-/);
  });

  it('Complete finishes the visit and notifies the customer', async () => {
    const res = await patch(entries[0].id, 'COMPLETED');
    expect(res.status).toBe(200);
    expect(res.body.data.nowServing).toBeNull();
    expect((await prisma.appointment.findUnique({ where: { id: appts[0].id } })).status).toBe('COMPLETED');
    const n = await prisma.notification.findFirst({ where: { userId: custs[0].id, type: 'APPOINTMENT_COMPLETED' } });
    expect(n.message).toMatch(/A-1/);
  });

  it('Skip moves a customer to the skipped list, tells them, and Return puts them back in order', async () => {
    const skip = await patch(entries[1].id, 'SKIPPED');
    expect(skip.status).toBe(200);
    expect(skip.body.data.skipped.map((s) => s.tokenLabel)).toEqual(['A-2']);
    expect(skip.body.data.entries.map((e) => e.tokenLabel)).toEqual(['A-3']);
    expect(await prisma.notification.count({ where: { userId: custs[1].id, type: 'QUEUE_POSITION_CHANGED' } })).toBe(1);

    const back = await patch(entries[1].id, 'WAITING');
    expect(back.body.data.skipped).toEqual([]);
    expect(back.body.data.entries.map((e) => e.tokenLabel)).toEqual(['A-2', 'A-3']); // original order restored
  });

  it('No-show marks the appointment, keeps the seat used, notifies, and is final', async () => {
    const res = await patch(entries[1].id, 'NO_SHOW');
    expect(res.status).toBe(200);
    expect((await prisma.appointment.findUnique({ where: { id: appts[1].id } })).status).toBe('NO_SHOW');
    expect((await prisma.appointmentSlot.findUnique({ where: { id: slots[1].id } })).bookedCount).toBe(1);
    expect(await prisma.notification.count({ where: { userId: custs[1].id, type: 'APPOINTMENT_NO_SHOW' } })).toBe(1);
    expect((await staffView()).entries.map((e) => e.tokenLabel)).toEqual(['A-3']);

    const again = await patch(entries[1].id, 'WAITING');
    expect(again.status).toBe(409);
  });

  it('rejects no-show from a customer', async () => {
    const res = await request(app)
      .patch(`/api/queues/service/${svc.id}/entries/${entries[2].id}`)
      .set(auth(custs[2]))
      .send({ status: 'NO_SHOW' });
    expect(res.status).toBe(403);
  });
});

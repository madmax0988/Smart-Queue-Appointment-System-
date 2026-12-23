/**
 * Integration test (needs DATABASE_URL + migrations, like the other DB tests).
 * Covers: no self-service STAFF sign-up, no passwordHash leak from the admin
 * staff list, and queue-entry ownership / terminal-state guards.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Security regressions', () => {
  const stamp = Date.now();
  let admin, staffA, customer, orgId, svcA, svcB, slotB, slotB2, apptB, entryB, queueBId;
  const created = { userIds: [] };

  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (name, role) => prisma.user.create({ data: { name, email: `${name}-${stamp}@test.dev`, passwordHash, role } });
    admin = await mk('sec-admin', 'ADMIN');
    staffA = await mk('sec-staff', 'STAFF');
    customer = await mk('sec-cust', 'CUSTOMER');
    created.userIds.push(admin.id, staffA.id, customer.id);

    const org = await prisma.organization.create({ data: { name: `Sec Org ${stamp}` } });
    orgId = org.id;
    svcA = await prisma.service.create({ data: { organizationId: orgId, name: 'A', durationMinutes: 10 } });
    svcB = await prisma.service.create({ data: { organizationId: orgId, name: 'B', durationMinutes: 10 } });
    await prisma.staffAssignment.create({ data: { staffId: staffA.id, serviceId: svcA.id } });

    const start = new Date(Date.now() + 3600_000);
    slotB = await prisma.appointmentSlot.create({
      data: { serviceId: svcB.id, startTime: start, endTime: new Date(start.getTime() + 600_000), capacity: 1 },
    });
    const laterStart = new Date(start.getTime() + 30 * 60_000);
    slotB2 = await prisma.appointmentSlot.create({
      data: { serviceId: svcB.id, startTime: laterStart, endTime: new Date(laterStart.getTime() + 600_000), capacity: 1 },
    });
    const res = await request(app)
      .post('/api/appointments')
      .set(auth(customer))
      .send({ serviceId: svcB.id, slotId: slotB.id });
    expect(res.status).toBe(201);
    apptB = res.body.data.appointment;
    const entry = await prisma.queueEntry.findUnique({ where: { appointmentId: apptB.id } });
    entryB = entry.id;
    queueBId = entry.queueId;
  });

  afterAll(async () => {
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: created.userIds } }, { email: { endsWith: `-${stamp}@test.dev` } }] } });
    await prisma.$disconnect();
  });

  it('ignores a requested STAFF/ADMIN role on public sign-up', async () => {
    for (const role of ['STAFF', 'ADMIN']) {
      const email = `selfrole-${role}-${stamp}@test.dev`;
      const res = await request(app).post('/api/auth/register').send({ name: 'Sneaky', email, password: 'Password123!', role });
      expect(res.status).toBe(201);
      expect(res.body.data.user.role).toBe('CUSTOMER');
    }
  });

  it('never returns passwordHash from the admin staff list', async () => {
    const res = await request(app).get('/api/admin/staff').set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/i);
  });

  it("blocks staff from touching another service's queue entry", async () => {
    // staffA is assigned to svcA only, but targets svcB's entry through svcA's URL.
    const res = await request(app)
      .patch(`/api/queues/service/${svcA.id}/entries/${entryB}`)
      .set(auth(staffA))
      .send({ status: 'CANCELLED' });
    expect(res.status).toBe(404);
    const entry = await prisma.queueEntry.findUnique({ where: { id: entryB } });
    expect(entry.status).toBe('WAITING');
  });

  it('blocks staff from cancelling or rescheduling appointments for unassigned services', async () => {
    const cancel = await request(app)
      .delete(`/api/appointments/${apptB.id}`)
      .set(auth(staffA));
    expect(cancel.status).toBe(403);

    const reschedule = await request(app)
      .patch(`/api/appointments/${apptB.id}`)
      .set(auth(staffA))
      .send({ newSlotId: slotB2.id });
    expect(reschedule.status).toBe(403);

    const appointment = await prisma.appointment.findUnique({ where: { id: apptB.id } });
    const slot = await prisma.appointmentSlot.findUnique({ where: { id: slotB.id } });
    expect(appointment.slotId).toBe(slotB.id);
    expect(slot.bookedCount).toBe(1);
  });

  it('notifies the appointment owner when assigned staff reschedules', async () => {
    await prisma.staffAssignment.create({ data: { staffId: staffA.id, serviceId: svcB.id } });
    const start = new Date(Date.now() + 2 * 3600_000);
    const oldSlot = await prisma.appointmentSlot.create({
      data: { serviceId: svcB.id, startTime: start, endTime: new Date(start.getTime() + 600_000), capacity: 1 },
    });
    const newStart = new Date(start.getTime() + 30 * 60_000);
    const newSlot = await prisma.appointmentSlot.create({
      data: { serviceId: svcB.id, startTime: newStart, endTime: new Date(newStart.getTime() + 600_000), capacity: 1 },
    });
    const booking = await request(app)
      .post('/api/appointments')
      .set(auth(customer))
      .send({ serviceId: svcB.id, slotId: oldSlot.id });
    expect(booking.status).toBe(201);

    const reschedule = await request(app)
      .patch(`/api/appointments/${booking.body.data.appointment.id}`)
      .set(auth(staffA))
      .send({ newSlotId: newSlot.id });
    expect(reschedule.status).toBe(200);

    const customerNotification = await prisma.notification.findFirst({
      where: { userId: customer.id, type: 'APPOINTMENT_RESCHEDULED' },
      orderBy: { createdAt: 'desc' },
    });
    const staffNotification = await prisma.notification.findFirst({
      where: { userId: staffA.id, type: 'APPOINTMENT_RESCHEDULED' },
    });
    expect(customerNotification).not.toBeNull();
    expect(staffNotification).toBeNull();
  });

  it('rejects changes to a cancelled entry and never double-releases the seat', async () => {
    await prisma.staffAssignment.createMany({
      data: [{ staffId: staffA.id, serviceId: svcB.id }],
      skipDuplicates: true,
    });

    const first = await request(app)
      .patch(`/api/queues/service/${svcB.id}/entries/${entryB}`)
      .set(auth(staffA))
      .send({ status: 'CANCELLED' });
    expect(first.status).toBe(200);

    const second = await request(app)
      .patch(`/api/queues/service/${svcB.id}/entries/${entryB}`)
      .set(auth(staffA))
      .send({ status: 'CANCELLED' });
    expect(second.status).toBe(409);

    const revive = await request(app)
      .patch(`/api/queues/service/${svcB.id}/entries/${entryB}`)
      .set(auth(staffA))
      .send({ status: 'WAITING' });
    expect(revive.status).toBe(409);

    const slot = await prisma.appointmentSlot.findUnique({ where: { id: slotB.id } });
    expect(slot.bookedCount).toBe(0);
    expect(queueBId).toBeTruthy();
  });
});

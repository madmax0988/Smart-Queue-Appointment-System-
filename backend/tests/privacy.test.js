/**
 * Integration test (needs DATABASE_URL + migrations). Customers must never see
 * other customers' names or entry ids, over REST or sockets; and concurrent
 * "call next" requests must not lose a call.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');
const { attachSocketServer, emitQueueUpdate } = require('../src/services/notification.service');
const { toPublicSnapshot, getOrCreateQueue } = require('../src/services/queue.service');
const { handleQueueSubscribe } = require('../src/sockets');
const { DEFAULT_TIMEZONE } = require('../src/utils/timezone');

const dbAvailable = !!process.env.DATABASE_URL;

describe('toPublicSnapshot / emitQueueUpdate', () => {
  const full = {
    queueId: 'q1',
    nowServing: 'A-1',
    waitingCount: 1,
    entries: [{ id: 'e1', tokenLabel: 'A-2', status: 'WAITING', position: 1, estimatedWaitMinutes: 5, customerName: 'Secret Name' }],
  };

  it('strips names and entry ids', () => {
    const pub = toPublicSnapshot(full);
    expect(JSON.stringify(pub)).not.toMatch(/Secret Name|e1/);
    expect(pub.entries[0]).toEqual({ tokenLabel: 'A-2', status: 'WAITING', position: 1, estimatedWaitMinutes: 5 });
    expect(pub.nowServing).toBe('A-1');
  });

  it('sends the full snapshot only to the staff room, the sanitized one to the public room', () => {
    const sent = [];
    attachSocketServer({ to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }) });
    emitQueueUpdate('svc1', full);
    const staff = sent.find((s) => s.room === 'queue-staff:svc1');
    const pub = sent.find((s) => s.room === 'queue:svc1');
    expect(staff.payload.entries[0].customerName).toBe('Secret Name');
    expect(pub.payload.entries[0].customerName).toBeUndefined();
    expect(sent).toHaveLength(2);
    attachSocketServer(null);
  });
});

(dbAvailable ? describe : describe.skip)('Queue privacy and call-next race', () => {
  const stamp = Date.now();
  let admin, staffIn, staffOut, custA, custB, custC, org, svc, otherSvc, queue;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });
  const fakeSocket = (user) => {
    const rooms = new Set();
    return { user: { id: user.id, role: user.role }, rooms, join: (r) => rooms.add(r), leave: (r) => rooms.delete(r) };
  };

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (name, role) => prisma.user.create({ data: { name: `${name}-${stamp}`, email: `${name}-${stamp}@test.dev`, passwordHash, role } });
    [admin, staffIn, staffOut, custA, custB, custC] = await Promise.all([
      mk('pv-admin', 'ADMIN'), mk('pv-staffin', 'STAFF'), mk('pv-staffout', 'STAFF'),
      mk('pv-a', 'CUSTOMER'), mk('pv-b', 'CUSTOMER'), mk('pv-c', 'CUSTOMER'),
    ]);
    org = await prisma.organization.create({ data: { name: `Privacy Org ${stamp}` } });
    svc = await prisma.service.create({ data: { organizationId: org.id, name: 'P svc', durationMinutes: 10 } });
    otherSvc = await prisma.service.create({ data: { organizationId: org.id, name: 'Other svc', durationMinutes: 10 } });
    await prisma.staffAssignment.create({ data: { staffId: staffIn.id, serviceId: svc.id } });
    await prisma.staffAssignment.create({ data: { staffId: staffOut.id, serviceId: otherSvc.id } });

    queue = await getOrCreateQueue(prisma, svc.id, new Date(), DEFAULT_TIMEZONE);
    const base = Date.now() + 3600_000;
    let token = 0;
    for (const [i, cust] of [custA, custB, custC].entries()) {
      const start = new Date(base + i * 600_000);
      const slot = await prisma.appointmentSlot.create({
        data: { serviceId: svc.id, startTime: start, endTime: new Date(start.getTime() + 600_000), capacity: 1, bookedCount: 1 },
      });
      const appt = await prisma.appointment.create({ data: { userId: cust.id, serviceId: svc.id, slotId: slot.id } });
      token += 1;
      await prisma.queueEntry.create({ data: { queueId: queue.id, appointmentId: appt.id, tokenNumber: token, tokenLabel: `A-${token}`, position: token } });
    }
    await prisma.queue.update({ where: { id: queue.id }, data: { lastToken: 3 } });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: org.id } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('requires authentication to read a queue', async () => {
    const res = await request(app).get(`/api/queues/service/${svc.id}`);
    expect(res.status).toBe(401);
  });

  it('hides names and entry ids from customers and unassigned staff', async () => {
    for (const viewer of [custA, staffOut]) {
      const res = await request(app).get(`/api/queues/service/${svc.id}`).set(auth(viewer));
      expect(res.status).toBe(200);
      expect(res.body.data.entries).toHaveLength(3);
      expect(JSON.stringify(res.body)).not.toMatch(/pv-[abc]-|"id"|customerName/);
    }
  });

  it('shows names and ids to assigned staff and admins', async () => {
    for (const viewer of [staffIn, admin]) {
      const res = await request(app).get(`/api/queues/service/${svc.id}`).set(auth(viewer));
      expect(res.body.data.entries[0].customerName).toMatch(/^pv-a-/);
      expect(res.body.data.entries[0].id).toBeTruthy();
    }
  });

  it('puts each role in the right socket room, and never both', async () => {
    const rooms = {};
    for (const [key, user] of Object.entries({ custA, staffIn, staffOut, admin })) {
      const s = fakeSocket(user);
      await handleQueueSubscribe(s, svc.id);
      rooms[key] = [...s.rooms];
    }
    expect(rooms.custA).toEqual([`queue:${svc.id}`]);
    expect(rooms.staffOut).toEqual([`queue:${svc.id}`]);
    expect(rooms.staffIn).toEqual([`queue-staff:${svc.id}`]);
    expect(rooms.admin).toEqual([`queue-staff:${svc.id}`]);
  });

  it('lists only assigned services for staff at /services/mine, all for admin, none for customers', async () => {
    const mine = await request(app).get('/api/services/mine').set(auth(staffIn));
    expect(mine.body.data.map((s) => s.id)).toEqual([svc.id]);
    const all = await request(app).get('/api/services/mine').set(auth(admin));
    expect(all.body.data.length).toBeGreaterThanOrEqual(2);
    const denied = await request(app).get('/api/services/mine').set(auth(custA));
    expect(denied.status).toBe(403);
  });

  it('does not lose a call when two staff press "Call next" at the same moment', async () => {
    const [r1, r2] = await Promise.all([
      request(app).patch(`/api/queues/service/${svc.id}/next`).set(auth(staffIn)),
      request(app).patch(`/api/queues/service/${svc.id}/next`).set(auth(admin)),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const entries = await prisma.queueEntry.findMany({ where: { queueId: queue.id }, orderBy: { tokenNumber: 'asc' } });
    // Serialized: A-1 was called then completed by the second call, which called A-2.
    expect(entries.map((e) => e.status)).toEqual(['COMPLETED', 'IN_SERVICE', 'WAITING']);
  });
});

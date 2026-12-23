const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken, issueRefreshToken } = require('../src/services/jwt.service');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Admin edit / delete', () => {
  const stamp = Date.now();
  let admin, staff, customer, org, svc, slot, appt;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });
  const api = (method, url, user = admin) => request(app)[method](`/api${url}`).set(auth(user));

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (n, role) => prisma.user.create({ data: { name: n, email: `${n}-${stamp}@test.dev`, passwordHash, role } });
    admin = await mk('am-admin', 'ADMIN');
    staff = await mk('am-staff', 'STAFF');
    customer = await mk('am-cust', 'CUSTOMER');
    org = await prisma.organization.create({ data: { name: `AM Org ${stamp}` } });
    svc = await prisma.service.create({ data: { organizationId: org.id, name: 'AM Svc', durationMinutes: 10 } });
    await prisma.staffAssignment.create({ data: { staffId: staff.id, serviceId: svc.id } });
    const start = new Date(Date.now() + 3 * 3600_000);
    slot = await prisma.appointmentSlot.create({
      data: { serviceId: svc.id, startTime: start, endTime: new Date(start.getTime() + 600_000), capacity: 2, bookedCount: 1 },
    });
    appt = await prisma.appointment.create({ data: { userId: customer.id, serviceId: svc.id, slotId: slot.id, status: 'CONFIRMED' } });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { name: { endsWith: String(stamp) } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('only admins can edit or delete', async () => {
    expect((await api('patch', `/organizations/${org.id}`, customer).send({ name: 'x' })).status).toBe(403);
    expect((await api('delete', `/services/${svc.id}`, staff)).status).toBe(403);
    expect((await api('patch', `/admin/staff/${staff.id}`, staff).send({ name: 'x' })).status).toBe(403);
  });

  it('edits an organization and a service', async () => {
    const o = await api('patch', `/organizations/${org.id}`).send({ description: 'Updated', timezone: 'Asia/Kolkata' });
    expect(o.status).toBe(200);
    expect(o.body.data.description).toBe('Updated');
    const s = await api('patch', `/services/${svc.id}`).send({ name: 'AM Svc 2', durationMinutes: 20, capacityPerSlot: 3 });
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ name: 'AM Svc 2', durationMinutes: 20, capacityPerSlot: 3 });
  });

  it('refuses to move a service to another organization or send unknown fields', async () => {
    const other = await prisma.organization.create({ data: { name: `AM Other ${stamp}` } });
    const res = await api('patch', `/services/${svc.id}`).send({ organizationId: other.id });
    expect(res.status).toBe(422);
    expect((await prisma.service.findUnique({ where: { id: svc.id } })).organizationId).toBe(org.id);
  });

  it('refuses to delete a service or organization with upcoming bookings, and loses nothing', async () => {
    const s = await api('delete', `/services/${svc.id}`);
    expect(s.status).toBe(409);
    expect(s.body.message).toMatch(/1 upcoming appointment/);
    const o = await api('delete', `/organizations/${org.id}`);
    expect(o.status).toBe(409);
    expect(await prisma.appointment.findUnique({ where: { id: appt.id } })).not.toBeNull();
    expect(await prisma.service.findUnique({ where: { id: svc.id } })).not.toBeNull();
  });

  it('allows deletion once the booking is cancelled', async () => {
    await prisma.appointment.update({ where: { id: appt.id }, data: { status: 'CANCELLED' } });
    expect((await api('delete', `/services/${svc.id}`)).status).toBe(200);
    expect(await prisma.service.findUnique({ where: { id: svc.id } })).toBeNull();
    expect((await api('delete', `/organizations/${org.id}`)).status).toBe(200);
    expect((await api('delete', `/organizations/${org.id}`)).status).toBe(404);
  });

  it('does not block deletion because of past or finished appointments', async () => {
    const o2 = await prisma.organization.create({ data: { name: `AM Past ${stamp}` } });
    const s2 = await prisma.service.create({ data: { organizationId: o2.id, name: 'Past' } });
    const past = new Date(Date.now() - 5 * 3600_000);
    const sl = await prisma.appointmentSlot.create({ data: { serviceId: s2.id, startTime: past, endTime: new Date(past.getTime() + 600_000) } });
    await prisma.appointment.create({ data: { userId: customer.id, serviceId: s2.id, slotId: sl.id, status: 'CONFIRMED' } });
    expect((await api('delete', `/organizations/${o2.id}`)).status).toBe(200);
  });

  it('edits staff, rejects duplicate email, and a password reset revokes sessions', async () => {
    const token = await issueRefreshToken(staff);
    const dup = await api('patch', `/admin/staff/${staff.id}`).send({ email: customer.email });
    expect(dup.status).toBe(409);

    const res = await api('patch', `/admin/staff/${staff.id}`).send({ name: 'Renamed Staff', password: 'NewPassword123!' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Renamed Staff');
    expect(res.body.data.passwordHash).toBeUndefined();
    expect(await prisma.refreshToken.findUnique({ where: { token } })).toBeNull();

    const login = await request(app).post('/api/auth/login').send({ email: staff.email, password: 'NewPassword123!' });
    expect(login.status).toBe(200);
  });

  it('does not leave an orphan staff account when a requested service is missing', async () => {
    const email = `am-orphan-${stamp}@test.dev`;
    const response = await api('post', '/admin/staff').send({
      name: 'Incomplete Staff',
      email,
      password: 'Password123!',
      serviceIds: ['00000000-0000-4000-8000-000000000099'],
    });

    expect(response.status).toBe(404);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });

  it('staff endpoints never touch admins or customers', async () => {
    expect((await api('patch', `/admin/staff/${customer.id}`).send({ name: 'Nope' })).status).toBe(404);
    expect((await api('delete', `/admin/staff/${admin.id}`)).status).toBe(404);
    expect(await prisma.user.findUnique({ where: { id: admin.id } })).not.toBeNull();
  });

  it('unassigns and deletes staff', async () => {
    const svc2 = await prisma.service.create({ data: { organizationId: (await prisma.organization.create({ data: { name: `AM Org2 ${stamp}` } })).id, name: 'S2' } });
    await api('post', '/admin/staff/assign').send({ staffId: staff.id, serviceId: svc2.id });
    expect((await api('delete', `/admin/staff/${staff.id}/services/${svc2.id}`)).status).toBe(200);
    expect((await api('delete', `/admin/staff/${staff.id}/services/${svc2.id}`)).status).toBe(404);

    expect((await api('delete', `/admin/staff/${staff.id}`)).status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: staff.id } })).toBeNull();
    expect((await api('delete', `/admin/staff/${staff.id}`)).status).toBe(404);
  });
});

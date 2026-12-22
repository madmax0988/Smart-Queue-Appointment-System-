/** Integration test (needs DATABASE_URL): notification read state is per-user. */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Notifications', () => {
  const stamp = Date.now();
  let a, b;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (n) => prisma.user.create({ data: { name: n, email: `${n}-${stamp}@test.dev`, passwordHash, role: 'CUSTOMER' } });
    [a, b] = await Promise.all([mk('nt-a'), mk('nt-b')]);
    const seed = (userId) => prisma.notification.createMany({ data: [1, 2, 3].map((i) => ({ userId, message: `n${i}`, type: 'ORG_DELAY' })) });
    await seed(a.id); await seed(b.id);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('requires authentication', async () => {
    expect((await request(app).patch('/api/notifications/read-all')).status).toBe(401);
  });

  it("marks all of the caller's notifications read and leaves other users' alone", async () => {
    const res = await request(app).patch('/api/notifications/read-all').set(auth(a));
    expect(res.status).toBe(200);
    expect(res.body.data.updated).toBe(3);
    expect(await prisma.notification.count({ where: { userId: a.id, readStatus: false } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: b.id, readStatus: false } })).toBe(3);
  });

  it('is idempotent', async () => {
    const res = await request(app).patch('/api/notifications/read-all').set(auth(a));
    expect(res.body.data.updated).toBe(0);
  });
});

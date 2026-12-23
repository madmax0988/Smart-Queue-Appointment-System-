/**
 * Integration test (needs DATABASE_URL): per-user chat limit, failed-login-only
 * limit, and the performance indexes. The LLM client is mocked so no request is
 * ever sent to an external service.
 */
process.env.CHAT_RATE_LIMIT_MAX = '3';
jest.mock('../src/ai/llmClient', () => ({ getClient: () => null }));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Hardening', () => {
  const stamp = Date.now();
  let a, b;
  const auth = (u) => ({ Authorization: `Bearer ${signAccessToken(u)}` });
  const chat = (u) => request(app).post('/api/chat').set(auth(u)).send({ message: 'hello' });

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const mk = (n) => prisma.user.create({ data: { name: n, email: `${n}-${stamp}@test.dev`, passwordHash, role: 'CUSTOMER' } });
    [a, b] = await Promise.all([mk('hd-a'), mk('hd-b')]);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@test.dev` } } });
    await prisma.$disconnect();
  });

  it('limits chat messages per user, and one user does not use up another\'s quota', async () => {
    const statuses = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await chat(a)).status);
    // First 3 reach the controller (AI "not configured" = 503); the 4th is stopped by the limiter.
    expect(statuses).toEqual([503, 503, 503, 429]);

    const blocked = await chat(a);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too quickly/i);

    expect((await chat(b)).status).toBe(503); // b has a full quota
  });

  it('counts only failed logins toward the login limit', async () => {
    const login = (password) => request(app).post('/api/auth/login').send({ email: `hd-a-${stamp}@test.dev`, password });
    // 12 successful logins must not use up the allowance...
    for (let i = 0; i < 12; i += 1) expect((await login('Password123!')).status).toBe(200);
    // ...but 10 wrong passwords do.
    for (let i = 0; i < 10; i += 1) expect((await login('wrong-password')).status).toBe(401);
    const blocked = await login('wrong-password');
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many attempts/i);
  });

  it('has the performance indexes', async () => {
    const rows = await prisma.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()`;
    const names = rows.map((r) => r.indexname);
    for (const idx of [
      'Appointment_slotId_idx',
      'Appointment_serviceId_status_idx',
      'ChatMessage_sessionId_createdAt_idx',
      'ChatSession_userId_updatedAt_idx',
      'RefreshToken_userId_idx',
      'StaffAssignment_serviceId_idx',
    ]) expect(names).toContain(idx);
  });
});

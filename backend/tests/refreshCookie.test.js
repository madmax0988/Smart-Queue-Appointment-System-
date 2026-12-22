const request = require('supertest');
const app = require('../src/app');
const prisma = require('../src/config/db');

const dbAvailable = !!process.env.DATABASE_URL;

(dbAvailable ? describe : describe.skip)('Refresh token cookie', () => {
  const email = `cookie-${Date.now()}@test.dev`;
  const cookieOf = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('sq_refresh='));
  const pair = (setCookie) => setCookie.split(';')[0];

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it('sets an HttpOnly cookie on register and keeps the token out of the body', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Cookie User', email, password: 'Password123!' });
    expect(res.status).toBe(201);
    expect(res.body.data.refreshToken).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/sq_refresh/);
    const c = cookieOf(res);
    expect(c).toBeDefined();
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/Path=\/api\/auth/);
    expect(c).toMatch(/SameSite=Lax/i); // dev; production uses None+Secure
    expect(c).toMatch(/Max-Age=\d+/);
  });

  it('uses SameSite=None; Secure in production', async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
      const c = cookieOf(res);
      expect(c).toMatch(/SameSite=None/i);
      expect(c).toMatch(/Secure/i);
      expect(c).toMatch(/HttpOnly/i);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it('refreshes from the cookie, rotates it, and rejects the old one', async () => {
    const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
    expect(login.body.data.refreshToken).toBeUndefined();
    const first = pair(cookieOf(login));

    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeDefined();
    expect(refreshed.body.data.user.email).toBe(email);
    expect(refreshed.body.data.refreshToken).toBeUndefined();
    const second = pair(cookieOf(refreshed));
    expect(second).not.toBe(first);

    // Replaying the already-rotated token fails and clears the cookie.
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(replay.status).toBe(401);
    expect(cookieOf(replay)).toMatch(/sq_refresh=;/);

    // The rotated token still works.
    expect((await request(app).post('/api/auth/refresh').set('Cookie', second)).status).toBe(200);
  });

  it('does not accept a token sent in the body any more', async () => {
    const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
    const token = decodeURIComponent(pair(cookieOf(login)).split('=')[1]);
    const res = await request(app).post('/api/auth/refresh').send({ refreshToken: token });
    expect(res.status).toBe(401);
  });

  it('returns 401 with no cookie', async () => {
    expect((await request(app).post('/api/auth/refresh')).status).toBe(401);
  });

  it('rejects refresh and logout from a foreign origin', async () => {
    const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
    const c = pair(cookieOf(login));
    const bad = await request(app).post('/api/auth/refresh').set('Cookie', c).set('Origin', 'https://evil.example');
    expect(bad.status).toBe(403);
    expect((await request(app).post('/api/auth/logout').set('Cookie', c).set('Origin', 'https://evil.example')).status).toBe(403);
    const ok = await request(app).post('/api/auth/refresh').set('Cookie', c).set('Origin', 'http://localhost:5173');
    expect(ok.status).toBe(200); // the refused attempts did not consume the token
  });

  it('logout revokes the token server-side and clears the cookie', async () => {
    const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
    const c = pair(cookieOf(login));
    const out = await request(app).post('/api/auth/logout').set('Cookie', c);
    expect(out.status).toBe(200);
    expect(cookieOf(out)).toMatch(/sq_refresh=;/);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', c)).status).toBe(401);
  });
});

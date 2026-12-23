jest.mock('../src/config/db', () => ({
  user: { update: jest.fn() },
}));

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'profile-test-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const prisma = require('../src/config/db');
const { signAccessToken } = require('../src/services/jwt.service');

describe('PATCH /api/auth/me', () => {
  const user = {
    id: 'f167bf51-2183-4f71-9606-7dc5f1962a4d',
    name: 'Original Name',
    email: 'profile-test@example.test',
    role: 'CUSTOMER',
  };
  const authorization = () => `Bearer ${signAccessToken(user)}`;

  beforeEach(() => {
    prisma.user.update.mockReset();
  });

  it('updates the authenticated user name and returns a fresh access token', async () => {
    const updatedUser = { ...user, name: 'Updated Name' };
    prisma.user.update.mockResolvedValue(updatedUser);

    const response = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', authorization())
      .send({ name: '  Updated Name  ' });

    expect(response.status).toBe(200);
    expect(response.body.data.user).toEqual(updatedUser);
    expect(jwt.verify(response.body.data.accessToken, process.env.JWT_ACCESS_SECRET).name).toBe('Updated Name');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { name: 'Updated Name' },
    });
  });

  it('rejects attempts to change protected profile fields', async () => {
    const response = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', authorization())
      .send({ name: 'Updated Name', role: 'ADMIN', email: 'other@example.test' });

    expect(response.status).toBe(422);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('requires authentication and a valid name', async () => {
    const unauthorized = await request(app).patch('/api/auth/me').send({ name: 'New Name' });
    const invalid = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', authorization())
      .send({ name: ' ' });

    expect(unauthorized.status).toBe(401);
    expect(invalid.status).toBe(422);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('returns not found if the authenticated account no longer exists', async () => {
    prisma.user.update.mockRejectedValue(Object.assign(new Error('Record not found'), { code: 'P2025' }));

    const response = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', authorization())
      .send({ name: 'Updated Name' });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('User not found');
  });
});

const express = require('express');
const request = require('supertest');
const slotsRoutes = require('../src/routes/slots.routes');
const { errorHandler } = require('../src/middleware/error');

const app = express();
app.use('/api/slots', slotsRoutes);
app.use(errorHandler);

describe('slot availability request validation', () => {
  it('rejects invalid calendar dates before touching the database', async () => {
    const response = await request(app)
      .get('/api/slots')
      .query({ serviceId: '00000000-0000-4000-8000-000000000001', date: '2026-02-30' });

    expect(response.status).toBe(422);
    expect(response.body.message).toBe('Validation failed');
  });
});

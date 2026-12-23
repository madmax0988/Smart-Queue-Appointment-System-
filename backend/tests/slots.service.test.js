const {
  getOrGenerateDaySlots,
  MAX_AUTO_GENERATION_DAYS,
} = require('../src/services/slots.service');

describe('on-demand slot generation', () => {
  const service = {
    id: 'service-1',
    durationMinutes: 60,
    capacityPerSlot: 1,
    organization: { timezone: 'UTC' },
  };
  const now = new Date('2026-03-01T10:00:00.000Z');

  function makePrisma(existingSlots = []) {
    return {
      appointmentSlot: {
        findMany: jest.fn().mockResolvedValue(existingSlots),
        createMany: jest.fn().mockResolvedValue({ count: 8 }),
      },
    };
  }

  it('auto-generates slots through the configured horizon', async () => {
    const prisma = makePrisma();
    const lastAllowedDate = new Date(now.getTime() + MAX_AUTO_GENERATION_DAYS * 86400000)
      .toISOString()
      .slice(0, 10);

    await getOrGenerateDaySlots(prisma, service, lastAllowedDate, now);

    expect(prisma.appointmentSlot.createMany).toHaveBeenCalledTimes(1);
  });

  it('does not persist slots beyond the configured horizon', async () => {
    const prisma = makePrisma();
    const beyondHorizon = new Date(now.getTime() + (MAX_AUTO_GENERATION_DAYS + 1) * 86400000)
      .toISOString()
      .slice(0, 10);

    await getOrGenerateDaySlots(prisma, service, beyondHorizon, now);

    expect(prisma.appointmentSlot.createMany).not.toHaveBeenCalled();
    expect(prisma.appointmentSlot.findMany).toHaveBeenCalledTimes(1);
  });

  it('does not replace existing admin-generated slots beyond the horizon', async () => {
    const existing = [{ id: 'pre-generated' }];
    const prisma = makePrisma(existing);
    const beyondHorizon = new Date(now.getTime() + (MAX_AUTO_GENERATION_DAYS + 1) * 86400000)
      .toISOString()
      .slice(0, 10);

    const result = await getOrGenerateDaySlots(prisma, service, beyondHorizon, now);

    expect(result.slots).toEqual(existing);
    expect(prisma.appointmentSlot.createMany).not.toHaveBeenCalled();
  });
});

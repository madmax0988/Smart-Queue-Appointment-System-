const {
  estimateWaitMinutes,
  remainingForInService,
  computeAverageWaitMinutes,
} = require('../src/services/waitTime.service');

describe('estimateWaitMinutes', () => {
  it('is 0 for the first person in line when nobody is being served', () => {
    expect(estimateWaitMinutes({ peopleAhead: 0, averageServiceMinutes: 10 })).toBe(0);
  });

  it('is average * people waiting ahead when nobody is being served', () => {
    expect(estimateWaitMinutes({ peopleAhead: 3, averageServiceMinutes: 9 })).toBe(27);
  });

  it('adds the remaining time of whoever is in service', () => {
    // 4 min left on the current customer, 2 waiting ahead at 10 min each
    expect(estimateWaitMinutes({ peopleAhead: 2, averageServiceMinutes: 10, inServiceRemainingMinutes: 4 })).toBe(24);
    // first in line behind the person being served waits just their remaining time
    expect(estimateWaitMinutes({ peopleAhead: 0, averageServiceMinutes: 10, inServiceRemainingMinutes: 4 })).toBe(4);
  });

  it('gives consecutive people consecutive (not duplicate) estimates', () => {
    const waits = [0, 1, 2].map((peopleAhead) => estimateWaitMinutes({ peopleAhead, averageServiceMinutes: 10 }));
    expect(waits).toEqual([0, 10, 20]);
  });

  it('never returns a negative estimate', () => {
    expect(estimateWaitMinutes({ peopleAhead: 0, averageServiceMinutes: 10, inServiceRemainingMinutes: -5 })).toBe(0);
    expect(estimateWaitMinutes({ peopleAhead: -2, averageServiceMinutes: 10 })).toBe(0);
  });

  it('falls back to a default average when the service has none', () => {
    expect(estimateWaitMinutes({ peopleAhead: 2, averageServiceMinutes: 0 })).toBe(20);
  });
});

describe('remainingForInService', () => {
  const now = new Date('2026-12-23T10:00:00Z');

  it('subtracts elapsed time from the average duration', () => {
    expect(remainingForInService(new Date('2026-12-23T09:56:00Z'), 15, now)).toBe(11);
  });

  it('is 0 (not negative) once the customer overruns', () => {
    expect(remainingForInService(new Date('2026-12-23T09:00:00Z'), 15, now)).toBe(0);
  });
});

describe('computeAverageWaitMinutes', () => {
  it('measures from slot start to being called, not from booking time', () => {
    const entries = [
      { slotStart: new Date('2026-12-23T09:00:00Z'), calledAt: new Date('2026-12-23T09:10:00Z') },
      { slotStart: new Date('2026-12-23T09:15:00Z'), calledAt: new Date('2026-12-23T09:35:00Z') },
    ];
    expect(computeAverageWaitMinutes(entries)).toBe(15);
  });

  it('counts being called before the slot as zero wait, not negative', () => {
    const entries = [
      { slotStart: new Date('2026-12-23T09:30:00Z'), calledAt: new Date('2026-12-23T09:00:00Z') },
      { slotStart: new Date('2026-12-23T09:00:00Z'), calledAt: new Date('2026-12-23T09:20:00Z') },
    ];
    expect(computeAverageWaitMinutes(entries)).toBe(10);
  });

  it('is 0 with no data', () => {
    expect(computeAverageWaitMinutes([])).toBe(0);
  });
});

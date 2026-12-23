const {
  isValidTimeZone,
  isValidDateString,
  zonedTimeToUtc,
  localDateString,
  startOfZonedDay,
  startOfNextZonedDay,
  formatLocal,
} = require('../src/utils/timezone');

describe('timezone helpers', () => {
  it('validates IANA zone names', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(undefined)).toBe(false);
  });

  it('accepts only real YYYY-MM-DD dates', () => {
    expect(isValidDateString('2026-02-28')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-2-08')).toBe(false);
    expect(() => startOfZonedDay('2026-02-29', 'UTC')).toThrow(/real date/i);
  });

  it('interprets timestamp strings in the requested timezone', () => {
    expect(startOfZonedDay('2026-12-22T20:00:00Z', 'Asia/Kolkata').toISOString()).toBe('2026-12-22T18:30:00.000Z');
  });

  it('converts wall-clock time in a zone to the right UTC instant', () => {
    // 09:00 IST (UTC+5:30) is 03:30 UTC
    expect(zonedTimeToUtc(2026, 12, 23, 9, 0, 'Asia/Kolkata').toISOString()).toBe('2026-12-23T03:30:00.000Z');
    // 09:00 EST (UTC-5) in December is 14:00 UTC
    expect(zonedTimeToUtc(2026, 12, 23, 9, 0, 'America/New_York').toISOString()).toBe('2026-12-23T14:00:00.000Z');
    // ...but EDT (UTC-4) in July is 13:00 UTC
    expect(zonedTimeToUtc(2026, 7, 1, 9, 0, 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
  });

  it('finds local midnight, independent of the server timezone', () => {
    expect(startOfZonedDay('2026-12-23', 'Asia/Kolkata').toISOString()).toBe('2026-12-22T18:30:00.000Z');
    expect(startOfZonedDay('2026-12-23', 'UTC').toISOString()).toBe('2026-12-23T00:00:00.000Z');
  });

  it('puts an instant on the correct local calendar day', () => {
    // 20:00 UTC on Dec 22 is already 01:30 on Dec 23 in India
    const instant = new Date('2026-12-22T20:00:00Z');
    expect(localDateString(instant, 'Asia/Kolkata')).toBe('2026-12-23');
    expect(localDateString(instant, 'UTC')).toBe('2026-12-22');
    expect(localDateString(instant, 'America/Los_Angeles')).toBe('2026-12-22');
    expect(startOfZonedDay(instant, 'Asia/Kolkata').toISOString()).toBe('2026-12-22T18:30:00.000Z');
  });

  it('computes the next local midnight, including across DST changes', () => {
    const day = startOfZonedDay('2026-12-23', 'Asia/Kolkata');
    expect(startOfNextZonedDay(day, 'Asia/Kolkata').toISOString()).toBe('2026-12-23T18:30:00.000Z');
    // US spring-forward day (2026-03-08) is only 23h long
    const dst = startOfZonedDay('2026-03-08', 'America/New_York');
    const next = startOfNextZonedDay(dst, 'America/New_York');
    expect((next - dst) / 3600000).toBe(23);
  });

  it('formats an instant in the zone', () => {
    expect(formatLocal(new Date('2026-12-23T03:30:00Z'), 'Asia/Kolkata')).toBe('2026-12-23 09:00');
  });
});

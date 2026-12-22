const { canTransition } = require('../src/services/queueTransitions');
const app = require('../src/app');

describe('canTransition', () => {
  it('allows normal staff actions from an active entry', () => {
    expect(canTransition('WAITING', 'SKIPPED')).toBe(true);
    expect(canTransition('WAITING', 'CANCELLED')).toBe(true);
    expect(canTransition('IN_SERVICE', 'COMPLETED')).toBe(true);
    expect(canTransition('SKIPPED', 'WAITING')).toBe(true);
  });

  it('treats COMPLETED, CANCELLED and NO_SHOW as terminal', () => {
    for (const to of ['WAITING', 'SKIPPED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']) {
      expect(canTransition('COMPLETED', to)).toBe(false);
      expect(canTransition('CANCELLED', to)).toBe(false);
      expect(canTransition('NO_SHOW', to)).toBe(false);
    }
  });

  it('allows a no-show from any live state, including a skipped customer', () => {
    for (const from of ['WAITING', 'CALLED', 'IN_SERVICE', 'SKIPPED']) expect(canTransition(from, 'NO_SHOW')).toBe(true);
  });

  it('rejects unknown states', () => {
    expect(canTransition('NOPE', 'WAITING')).toBe(false);
  });
});

describe('app config', () => {
  it('trusts one proxy hop so rate limits are per real client IP', () => {
    expect(app.get('trust proxy')).toBe(1);
  });
});

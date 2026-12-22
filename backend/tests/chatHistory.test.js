const { buildHistory } = require('../src/ai/chatController');

describe('buildHistory', () => {
  const m = (role, content, iso) => ({ role, content, createdAt: new Date(iso) });

  it('restores chronological order regardless of input order', () => {
    const msgs = [
      m('assistant', 'second', '2026-12-23T10:00:02Z'),
      m('user', 'first', '2026-12-23T10:00:01Z'),
      m('user', 'third', '2026-12-23T10:00:03Z'),
    ];
    expect(buildHistory(msgs).map((x) => x.content)).toEqual(['first', 'second', 'third']);
  });

  it('drops leading assistant turns left over from truncation', () => {
    const msgs = [
      m('assistant', 'orphan', '2026-12-23T10:00:00Z'),
      m('user', 'q', '2026-12-23T10:00:01Z'),
      m('assistant', 'a', '2026-12-23T10:00:02Z'),
    ];
    expect(buildHistory(msgs)).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' },
    ]);
  });

  it('handles an empty history and does not mutate its input', () => {
    expect(buildHistory([])).toEqual([]);
    const msgs = [m('user', 'b', '2026-12-23T10:00:02Z'), m('user', 'a', '2026-12-23T10:00:01Z')];
    buildHistory(msgs);
    expect(msgs[0].content).toBe('b');
  });
});

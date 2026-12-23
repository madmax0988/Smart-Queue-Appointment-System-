const {
  buildHistory,
  takeNewestMessages,
} = require('../src/ai/chatController');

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

  describe('takeNewestMessages', () => {
    it('returns the newest messages in chronological order and reports truncation', () => {
      const newestFirst = [
        { id: '3', content: 'newest' },
        { id: '2', content: 'middle' },
        { id: '1', content: 'oldest' },
      ];

      expect(takeNewestMessages(newestFirst, 2)).toEqual({
        messages: [newestFirst[1], newestFirst[0]],
        hasOlderMessages: true,
      });
    });

    it('does not report truncation when all messages fit', () => {
      expect(takeNewestMessages([{ content: 'only' }])).toEqual({
        messages: [{ content: 'only' }],
        hasOlderMessages: false,
      });
    });

    it('bounds the default history response to the newest messages', () => {
      const newestFirst = Array.from({ length: 101 }, (_, index) => ({ content: `${101 - index}` }));
      const result = takeNewestMessages(newestFirst);

      expect(result.messages).toHaveLength(100);
      expect(result.messages[0].content).toBe('2');
      expect(result.messages[99].content).toBe('101');
      expect(result.hasOlderMessages).toBe(true);
    });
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

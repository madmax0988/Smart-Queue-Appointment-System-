import { useCallback, useEffect, useRef, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/authStore';

const GREETING = { role: 'assistant', content: "Hi! I'm your appointment assistant. Ask me about services, bookings, or your queue status." };
const SUGGESTIONS = ['What services are available?', 'Show my appointments', 'Where am I in the queue?'];

// Other pages listen for this and refetch, since the assistant can book,
// cancel or reschedule on the user's behalf.
export const DATA_CHANGED_EVENT = 'data:maybe-changed';

export default function ChatWidget() {
  const userId = useAuthStore((s) => s.user?.id);
  const storageKey = `smart-queue-chat-${userId}`;
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState(() => localStorage.getItem(storageKey));
  const [messages, setMessages] = useState([GREETING]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const restored = useRef(false);

  // Restore the previous conversation the first time the panel opens.
  useEffect(() => {
    if (!open || restored.current || !sessionId) return;
    restored.current = true;
    client
      .get(`/chat/sessions/${sessionId}`)
      .then(({ data }) => {
        if (data.data.length) setMessages(data.data.map((m) => ({ role: m.role, content: m.content })));
      })
      .catch(() => {
        // Session no longer exists: start fresh.
        localStorage.removeItem(storageKey);
        setSessionId(null);
      });
  }, [open, sessionId, storageKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages, open, sending]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  const send = async (text) => {
    const message = text.trim();
    if (!message || sending) return;

    setMessages((prev) => [...prev, { role: 'user', content: message }]);
    setInput('');
    setSending(true);
    setError('');

    try {
      const { data } = await client.post('/chat', sessionId ? { message, sessionId } : { message });
      if (data.data.sessionId !== sessionId) {
        setSessionId(data.data.sessionId);
        localStorage.setItem(storageKey, data.data.sessionId);
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: data.data.reply }]);
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    } catch (err) {
      // Take the failed message back out and return it to the box so it can be resent.
      setMessages((prev) => prev.slice(0, -1));
      setInput(message);
      setError(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const newChat = () => {
    localStorage.removeItem(storageKey);
    setSessionId(null);
    setMessages([GREETING]);
    setError('');
  };

  return (
    <div className="fixed bottom-5 right-5 z-30">
      {open && (
        <div
          role="dialog"
          aria-label="Appointment assistant"
          className="mb-3 flex h-[28rem] max-h-[70vh] w-[calc(100vw-2.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between bg-brand-600 px-4 py-3 text-white">
            <span className="text-sm font-semibold">Smart Appointment Assistant</span>
            <div className="flex items-center gap-3">
              {messages.length > 1 && (
                <button onClick={newChat} className="text-xs text-white/80 underline hover:text-white">New chat</button>
              )}
              <button onClick={close} aria-label="Close chat" className="text-white/80 hover:text-white">✕</button>
            </div>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3" aria-live="polite">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'ml-auto bg-brand-600 text-white' : 'bg-slate-100 text-slate-800'}`}
              >
                {m.content}
              </div>
            ))}
            {messages.length === 1 && !sending && (
              <div className="flex flex-wrap gap-2 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-full border border-brand-500 px-3 py-1 text-xs text-brand-700 hover:bg-brand-50">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {sending && <div className="max-w-[85%] rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-400">Thinking…</div>}
            {error && <p role="alert" className="text-xs text-red-600">{error} Your message is back in the box — press Send to retry.</p>}
            <div ref={bottomRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex gap-2 border-t border-slate-100 p-2">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about services, bookings, queue…"
              aria-label="Message"
              className="input"
              disabled={sending}
              maxLength={2000}
            />
            <button type="submit" className="btn-primary" disabled={sending || !input.trim()}>Send</button>
          </form>
        </div>
      )}
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg hover:bg-brand-700"
        aria-label="Toggle chat assistant"
        aria-expanded={open}
      >
        <ChatIcon />
      </button>
    </div>
  );
}

function ChatIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

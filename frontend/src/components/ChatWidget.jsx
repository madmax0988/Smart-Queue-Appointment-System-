import { useCallback, useEffect, useRef, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/authStore';

const GREETING = { role: 'assistant', content: "Hi! I'm your appointment assistant. Ask me about services, bookings, or your queue status." };
const SUGGESTIONS = ['What services are available?', 'Show my appointments', 'Where am I in the queue?'];
const MAX_VISIBLE_MESSAGES = 100;

function readChatSession(key) {
  try {
    return { sessionId: localStorage.getItem(key), error: '' };
  } catch {
    return {
      sessionId: null,
      error: 'Saved chat history is unavailable in this browser. You can still chat, but it may not persist after you leave.',
    };
  }
}

function saveChatSession(key, sessionId) {
  try {
    localStorage.setItem(key, sessionId);
    return true;
  } catch {
    return false;
  }
}

function clearChatSession(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Other pages listen for this and refetch, since the assistant can book,
// cancel or reschedule on the user's behalf.
export const DATA_CHANGED_EVENT = 'data:maybe-changed';

export default function ChatWidget() {
  const userId = useAuthStore((s) => s.user?.id);
  const storageKey = `smart-queue-chat-${userId}`;
  const [open, setOpen] = useState(false);
  const [initialSession] = useState(() => readChatSession(storageKey));
  const [sessionId, setSessionId] = useState(initialSession.sessionId);
  const [messages, setMessages] = useState([GREETING]);
  const [historyTruncated, setHistoryTruncated] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [error, setError] = useState(initialSession.error);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const restored = useRef(false);

  const restoreConversation = useCallback(async () => {
    if (!sessionId) return;
    restored.current = true;
    setRestoring(true);
    setRestoreFailed(false);
    setError('');
    try {
      const { data } = await client.get(`/chat/sessions/${sessionId}`);
      setMessages(data.data.messages.map((m) => ({ role: m.role, content: m.content })));
      setHistoryTruncated(data.data.hasOlderMessages);
    } catch (err) {
      if (err?.response?.status === 404) {
        const cleared = clearChatSession(storageKey);
        setSessionId(null);
        setMessages([GREETING]);
        setHistoryTruncated(false);
        setRestoreFailed(false);
        if (!cleared) setError('The previous chat no longer exists, but this browser could not clear its saved session ID.');
      } else {
        setError(`Could not restore your previous conversation. ${getErrorMessage(err)}`);
        restored.current = false;
        setRestoreFailed(true);
      }
    } finally {
      setRestoring(false);
    }
  }, [sessionId, storageKey]);

  // Restore the previous conversation the first time the panel opens.
  useEffect(() => {
    if (!open || restored.current || !sessionId) return;
    restoreConversation();
  }, [open, sessionId, restoreConversation]);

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

    if (messages.length >= MAX_VISIBLE_MESSAGES) setHistoryTruncated(true);
    setMessages((prev) => [...prev, { role: 'user', content: message }].slice(-MAX_VISIBLE_MESSAGES));
    setInput('');
    setSending(true);
    setError('');

    try {
      const { data } = await client.post('/chat', sessionId ? { message, sessionId } : { message });
      if (data.data.sessionId !== sessionId) {
        setSessionId(data.data.sessionId);
        if (!saveChatSession(storageKey, data.data.sessionId)) {
          setError('Your chat is available now, but this browser could not save it for your next visit.');
        }
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: data.data.reply }].slice(-MAX_VISIBLE_MESSAGES));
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
    const cleared = clearChatSession(storageKey);
    setSessionId(null);
    setMessages([GREETING]);
    setHistoryTruncated(false);
    setRestoreFailed(false);
    setError(cleared ? '' : 'The chat was reset for now, but this browser could not clear its saved session ID.');
    restored.current = true;
  };

  return (
    <div className="fixed bottom-4 right-4 z-30 sm:bottom-5 sm:right-5">
      {open && (
        <div
          role="dialog"
          aria-label="Appointment assistant"
          className="mb-3 flex h-[min(32rem,calc(100dvh-6rem))] max-h-[calc(100dvh-6rem)] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between bg-brand-700 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15"><ChatIcon /></span>
              <div>
                <p className="text-sm font-semibold">Appointment assistant</p>
                <p className="text-xs text-blue-100">Here to help with your visit</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={newChat}
                  className="rounded px-2 py-1 text-xs font-medium text-white/90 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={sending || restoring}
                >
                  New chat
                </button>
              )}
              <button type="button" onClick={close} aria-label="Close chat" className="rounded p-1 text-white/80 hover:bg-white/10 hover:text-white">✕</button>
            </div>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 px-3 py-4 sm:px-4" aria-live="polite">
            {historyTruncated && (
              <p role="status" className="text-center text-xs text-slate-500">Showing recent messages. Older conversation history is not displayed here.</p>
            )}
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${m.role === 'user' ? 'ml-auto rounded-br-md bg-brand-600 text-white' : 'rounded-bl-md border border-slate-100 bg-white text-slate-800'}`}
              >
                {m.content}
              </div>
            ))}
            {restoring && <div role="status" className="max-w-[88%] rounded-2xl rounded-bl-md border border-slate-100 bg-white px-3.5 py-2.5 text-sm text-slate-500">Restoring your conversation…</div>}
            {messages.length === 1 && !sending && !restoring && (
              <div className="flex flex-wrap gap-2 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button type="button" key={s} onClick={() => send(s)} className="rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 transition hover:border-brand-400 hover:bg-brand-50">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {sending && <div role="status" className="max-w-[88%] rounded-2xl rounded-bl-md border border-slate-100 bg-white px-3.5 py-2.5 text-sm text-slate-500">Thinking…</div>}
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <p>{error}</p>
                {restoreFailed && sessionId && (
                  <button type="button" onClick={restoreConversation} className="mt-1 font-semibold underline">Try restoring again</button>
                )}
                {!restoring && input && <p className="mt-1">Your message is ready to retry.</p>}
              </div>
            )}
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
              disabled={sending || restoring}
              maxLength={2000}
            />
            <button type="submit" className="btn-primary" disabled={sending || restoring || !input.trim()}>Send</button>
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

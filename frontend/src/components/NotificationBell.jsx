import { useEffect, useRef, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { getSocket, onSocketChange } from '../store/socketStore';
import { useAuthStore } from '../store/authStore';

export default function NotificationBell() {
  const ready = useAuthStore((state) => state.ready);
  const userId = useAuthStore((state) => state.user?.id);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const ref = useRef(null);
  const mutationInProgress = useRef(false);

  useEffect(() => {
    if (!ready || !userId) return undefined;
    let mounted = true;
    setLoading(true);
    setError('');
    setNotifications([]);
    client
      .get('/notifications')
      .then(({ data }) => mounted && setNotifications(data.data))
      .catch((err) => mounted && setError(getErrorMessage(err)))
      .finally(() => mounted && setLoading(false));

    const handleNew = (notification) => setNotifications((prev) => (
      prev.some((item) => item.id === notification.id) ? prev : [notification, ...prev]
    ));
    let current = null;
    const attach = (socket) => {
      current = socket;
      current?.on('notification:new', handleNew);
    };
    attach(getSocket());
    const unsubscribe = onSocketChange((socket) => {
      current?.off('notification:new', handleNew);
      attach(socket);
    });

    return () => {
      mounted = false;
      current?.off('notification:new', handleNew);
      unsubscribe();
    };
  }, [ready, userId]);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.readStatus).length;

  const refreshNotifications = () => {
    if (mutationInProgress.current) return;
    setLoading(true);
    setError('');
    client
      .get('/notifications')
      .then(({ data }) => setNotifications(data.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  const restoreSnapshot = (previous) => {
    const previousIds = new Set(previous.map((notification) => notification.id));
    setNotifications((current) => [
      ...current.filter((notification) => !previousIds.has(notification.id)),
      ...previous,
    ]);
  };

  const markRead = async (id) => {
    if (mutationInProgress.current) return;
    const previous = notifications;
    if (previous.find((n) => n.id === id)?.readStatus) return;
    mutationInProgress.current = true;
    setMutating(true);
    setError('');
    setNotifications((current) => current.map((n) => (n.id === id ? { ...n, readStatus: true } : n)));
    try {
      await client.patch(`/notifications/${id}/read`);
    } catch (err) {
      restoreSnapshot(previous);
      setError(getErrorMessage(err));
    } finally {
      mutationInProgress.current = false;
      setMutating(false);
    }
  };

  const markAllRead = async () => {
    if (mutationInProgress.current) return;
    const previous = notifications;
    if (unreadCount === 0) return;
    mutationInProgress.current = true;
    setMutating(true);
    setError('');
    setNotifications((current) => current.map((n) => ({ ...n, readStatus: true })));
    try {
      await client.patch('/notifications/read-all');
    } catch (err) {
      restoreSnapshot(previous);
      setError(getErrorMessage(err));
    } finally {
      mutationInProgress.current = false;
      setMutating(false);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-full p-2 hover:bg-slate-100"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <BellIcon />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section aria-label="Notifications" className="fixed left-4 right-4 top-16 z-30 max-h-[min(28rem,calc(100vh-6rem))] w-auto max-w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[min(20rem,calc(100vw-2rem))]">
          <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
              <p className="mt-0.5 text-xs text-slate-500">{unreadCount ? `${unreadCount} unread` : 'You’re all caught up'}</p>
            </div>
            {unreadCount > 0 && (
              <button type="button" onClick={markAllRead} disabled={mutating} className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50">
                Mark all read
              </button>
            )}
          </div>
          {error && (
            <div role="alert" className="flex items-start justify-between gap-3 p-4 text-sm text-red-600">
              <span>{error}</span>
              <button type="button" className="shrink-0 font-semibold underline" onClick={refreshNotifications} disabled={loading}>Try again</button>
            </div>
          )}
          {loading && (
            <div role="status" className="flex items-center gap-3 p-4 text-sm text-slate-500">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
              Loading notifications…
            </div>
          )}
          {!loading && !error && notifications.length === 0 && (
            <div className="flex flex-col items-center px-4 py-8 text-center">
              <span className="rounded-full bg-brand-50 p-3 text-brand-700"><BellIcon /></span>
              <p className="mt-3 text-sm font-medium text-slate-800">No notifications yet</p>
              <p className="mt-1 text-xs text-slate-500">Updates about your appointments will appear here.</p>
            </div>
          )}
          {notifications.map((n) => (
            <button
              key={n.id}
              onClick={() => markRead(n.id)}
              disabled={mutating || loading}
              aria-label={n.readStatus ? `Notification: ${n.message}` : `Mark as read: ${n.message}`}
              className={`flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${n.readStatus ? 'text-slate-600' : 'bg-brand-50/40 text-slate-900'}`}
            >
              <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readStatus ? 'bg-slate-200' : 'bg-brand-600'}`} />
              <span className="min-w-0">
                <span className={`block text-sm ${n.readStatus ? 'font-normal' : 'font-medium'}`}>{n.message}</span>
                <span className="mt-1 block text-xs font-normal text-slate-400">{new Date(n.createdAt).toLocaleString()}</span>
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13.73 21a2 2 0 01-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

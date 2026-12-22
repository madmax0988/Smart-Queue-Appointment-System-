import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { getSocket, onSocketChange } from '../store/socketStore';
import { statusLabel } from '../utils/status';

// What the customer should do right now, derived from their queue entry.
function turnBanner(status) {
  if (!status) return null;
  if (status.status === 'IN_SERVICE' || status.status === 'CALLED') {
    return { tone: 'bg-green-600 text-white', title: "It's your turn!", body: 'Please proceed to the counter now.' };
  }
  if (status.status === 'WAITING' && status.position === 1) {
    return { tone: 'bg-amber-100 text-amber-900', title: "You're next", body: 'Please be ready — you will be called shortly.' };
  }
  if (status.status === 'SKIPPED') {
    return { tone: 'bg-amber-100 text-amber-900', title: 'You were skipped', body: 'Please check in with the front desk to rejoin the queue.' };
  }
  if (status.status === 'NO_SHOW') {
    return { tone: 'bg-red-100 text-red-800', title: 'Marked as no-show', body: 'You can book a new appointment if you still need to be seen.' };
  }
  if (status.status === 'COMPLETED') {
    return { tone: 'bg-slate-100 text-slate-700', title: 'Visit completed', body: 'Thank you!' };
  }
  if (status.status === 'CANCELLED') {
    return { tone: 'bg-slate-100 text-slate-700', title: 'Appointment cancelled', body: '' };
  }
  return null;
}

export default function QueueTracking() {
  const { appointmentId } = useParams();
  const [appointment, setAppointment] = useState(null);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    client
      .get('/appointments/me')
      .then(({ data }) => {
        if (!mounted) return;
        const found = data.data.find((a) => a.id === appointmentId);
        setAppointment(found || null);
      })
      .catch((err) => mounted && setError(getErrorMessage(err)));
    return () => { mounted = false; };
  }, [appointmentId]);

  const refresh = () => {
    client
      .get(`/queues/appointment/${appointmentId}`)
      .then(({ data }) => setStatus(data.data))
      .catch((err) => setError(getErrorMessage(err)));
  };

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 15000);
    return () => clearInterval(interval);
  }, [appointmentId]);

  useEffect(() => {
    if (!appointment) return;
    const handleUpdate = () => refresh();
    let current = null;
    const attach = (socket) => {
      current = socket;
      if (!current) return;
      current.emit('queue:subscribe', appointment.serviceId);
      current.on('queue:updated', handleUpdate);
      current.on('token:called', handleUpdate);
    };
    const detach = () => {
      if (!current) return;
      current.emit('queue:unsubscribe', appointment.serviceId);
      current.off('queue:updated', handleUpdate);
      current.off('token:called', handleUpdate);
    };
    attach(getSocket());
    const unsubscribe = onSocketChange((socket) => {
      detach();
      attach(socket);
    });
    return () => {
      detach();
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointment]);

  return (
    <div className="mx-auto mt-10 max-w-lg px-4">
      <Link to="/dashboard" className="text-sm text-brand-600 hover:underline">&larr; Back to dashboard</Link>
      <h1 className="mt-4 mb-6 text-2xl font-semibold">Live queue status</h1>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!status && !error && <p className="text-sm text-slate-500">Loading queue status…</p>}

      {status && turnBanner(status) && (
        <div role="status" data-testid="turn-banner" className={`mb-4 rounded-xl px-4 py-3 ${turnBanner(status).tone}`}>
          <p className="text-lg font-semibold">{turnBanner(status).title}</p>
          {turnBanner(status).body && <p className="text-sm">{turnBanner(status).body}</p>}
        </div>
      )}

      {status && (
        <div className="card">
          <div className="grid grid-cols-2 gap-6 text-center">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Now serving</p>
              <p className="mt-1 text-3xl font-bold text-slate-800">{status.nowServing || '—'}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Your token</p>
              <p className="mt-1 text-3xl font-bold text-brand-700">{status.tokenLabel}</p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-6 text-center">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Status</p>
              <p className="mt-1 font-medium">{statusLabel(status.status)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">People ahead</p>
              <p className="mt-1 font-medium">{status.position != null ? Math.max(status.position - 1, 0) : '—'}</p>
            </div>
          </div>

          {status.status === 'WAITING' && (
            <div className="mt-6 rounded-lg bg-brand-50 p-4 text-center">
              <p className="text-xs uppercase tracking-wide text-brand-600">Estimated wait</p>
              <p className="mt-1 text-2xl font-bold text-brand-700">{status.estimatedWaitMinutes} min</p>
            </div>
          )}
          <p className="mt-4 text-center text-xs text-slate-400">Estimate only — updates live as the queue moves.</p>
        </div>
      )}
    </div>
  );
}

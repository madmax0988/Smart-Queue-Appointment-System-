import { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { getSocket, onSocketChange } from '../store/socketStore';
import { statusLabel } from '../utils/status';

// What the customer should do right now, derived from their queue entry.
function turnBanner(status) {
  if (!status) return null;
  if (status.status === 'IN_SERVICE' || status.status === 'CALLED') {
    return { tone: 'border-green-200 bg-green-50 text-green-900', title: "It's your turn!", body: 'Please proceed to the counter now.' };
  }
  if (status.status === 'WAITING' && status.position === 1) {
    return { tone: 'border-amber-200 bg-amber-50 text-amber-900', title: "You're next", body: 'Please be ready — you will be called shortly.' };
  }
  if (status.status === 'SKIPPED') {
    return { tone: 'border-amber-200 bg-amber-50 text-amber-900', title: 'You were skipped', body: 'Please check in with the front desk to rejoin the queue.' };
  }
  if (status.status === 'NO_SHOW') {
    return { tone: 'border-red-200 bg-red-50 text-red-800', title: 'Marked as no-show', body: 'You can book a new appointment if you still need to be seen.' };
  }
  if (status.status === 'COMPLETED') {
    return { tone: 'border-slate-200 bg-slate-50 text-slate-700', title: 'Visit completed', body: 'Thank you!' };
  }
  if (status.status === 'CANCELLED') {
    return { tone: 'border-slate-200 bg-slate-50 text-slate-700', title: 'Appointment cancelled', body: '' };
  }
  return null;
}

export default function QueueTracking() {
  const { appointmentId } = useParams();
  const [appointment, setAppointment] = useState(null);
  const [appointmentLoading, setAppointmentLoading] = useState(true);
  const [appointmentError, setAppointmentError] = useState('');
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let mounted = true;
    setAppointmentLoading(true);
    setAppointmentError('');
    client
      .get('/appointments/me')
      .then(({ data }) => {
        if (!mounted) return;
        const found = data.data.find((a) => a.id === appointmentId);
        setAppointment(found || null);
        if (!found) setAppointmentError('This appointment could not be found in your account.');
      })
      .catch((err) => mounted && setAppointmentError(getErrorMessage(err)))
      .finally(() => mounted && setAppointmentLoading(false));
    return () => { mounted = false; };
  }, [appointmentId]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    client
      .get(`/queues/appointment/${appointmentId}`)
      .then(({ data }) => {
        setStatus(data.data);
        setError('');
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setRefreshing(false));
  }, [appointmentId]);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 15000);
    return () => clearInterval(interval);
  }, [refresh]);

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
  }, [appointment, refresh]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-9">
      <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
        <span aria-hidden="true">&larr;</span> Back to appointments
      </Link>

      <header className="mb-6 mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-brand-700">LIVE QUEUE</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Track your place</h1>
          {appointment && (
            <p className="mt-1 text-sm text-slate-500">
              {appointment.service.name} · {appointment.service.organization.name}
            </p>
          )}
        </div>
        <button type="button" className="btn-secondary w-full gap-2 sm:w-auto" onClick={refresh} disabled={refreshing}>
          <RefreshIcon spinning={refreshing} />
          {refreshing ? 'Updating…' : 'Refresh status'}
        </button>
      </header>

      {appointmentLoading && (
        <div role="status" className="card flex items-center gap-3 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          Loading your appointment…
        </div>
      )}

      {!appointmentLoading && appointmentError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <p className="font-semibold">Unable to load this appointment</p>
          <p className="mt-1">{appointmentError}</p>
          <Link to="/dashboard" className="mt-3 inline-block font-semibold text-brand-700 hover:underline">Return to appointments</Link>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          <button type="button" className="font-semibold text-red-800 underline" onClick={refresh} disabled={refreshing}>Try again</button>
        </div>
      )}

      {!status && !error && !appointmentLoading && !appointmentError && (
        <div role="status" className="card flex items-center gap-3 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          Loading live queue status…
        </div>
      )}

      {status && (
        <div className="space-y-5">
          {turnBanner(status) && (
            <div role="status" data-testid="turn-banner" className={`rounded-xl border px-4 py-3 ${turnBanner(status).tone}`}>
              <p className="font-semibold">{turnBanner(status).title}</p>
              {turnBanner(status).body && <p className="mt-0.5 text-sm">{turnBanner(status).body}</p>}
            </div>
          )}

          <section aria-label="Your queue status" className="card overflow-hidden p-0">
            <div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7">
              <div>
                <p className="text-sm font-medium text-slate-500">Your queue token</p>
                <p className="mt-1 text-4xl font-bold tracking-tight text-brand-700 sm:text-5xl">{status.tokenLabel}</p>
                <span className="mt-3 inline-flex rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">
                  {statusLabel(status.status)}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 px-6 py-4 text-left sm:min-w-44 sm:text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Now serving</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{status.nowServing || '—'}</p>
              </div>
            </div>

            {['WAITING', 'CALLED', 'IN_SERVICE', 'COMPLETED'].includes(status.status) && (
              <QueueProgress status={status.status} />
            )}

            <div className="grid grid-cols-1 divide-y divide-slate-100 border-t border-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <QueueMetric label="People ahead" value={status.position != null ? Math.max(status.position - 1, 0) : '—'} />
              <QueueMetric
                label="Estimated wait"
                value={status.status === 'WAITING' ? `${status.estimatedWaitMinutes} min` : status.status === 'IN_SERVICE' || status.status === 'CALLED' ? 'Your turn' : '—'}
              />
              <QueueMetric label="Your position" value={status.position != null ? `#${status.position}` : '—'} />
            </div>
          </section>

          <p className="text-center text-xs text-slate-500">
            Queue status updates live. Wait times are estimates and may change as service progresses.
          </p>
        </div>
      )}
    </main>
  );
}

function QueueMetric({ label, value }) {
  return (
    <div className="px-5 py-4 sm:px-6">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
    </div>
  );
}

function QueueProgress({ status }) {
  const currentStep = { WAITING: 1, CALLED: 2, IN_SERVICE: 2, COMPLETED: 3 }[status];
  const labels = ['Booked', 'In queue', 'Your turn', 'Complete'];

  return (
    <ol aria-label="Appointment progress" className="grid grid-cols-4 border-t border-slate-100 px-2 py-5 sm:px-5">
      {labels.map((label, index) => {
        const complete = status === 'COMPLETED' || index < currentStep;
        const current = status !== 'COMPLETED' && index === currentStep;
        return (
          <li key={label} className="relative flex flex-col items-center text-center">
            {index > 0 && (
              <span aria-hidden="true" className={`absolute right-1/2 top-3 h-0.5 w-full ${index <= currentStep ? 'bg-brand-500' : 'bg-slate-200'}`} />
            )}
            <span className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold ${
              complete || current ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-400'
            }`}>
              {complete && status === 'COMPLETED' ? '✓' : index + 1}
            </span>
            <span className={`mt-2 text-[10px] font-medium sm:text-xs ${complete || current ? 'text-brand-700' : 'text-slate-400'}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function RefreshIcon({ spinning }) {
  return (
    <svg aria-hidden="true" className={`h-4 w-4 ${spinning ? 'animate-spin' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M20 7v5h-5M4 17v-5h5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

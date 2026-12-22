import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { DATA_CHANGED_EVENT } from '../components/ChatWidget';
import { dateInTz, formatDate, formatDateTime, formatTime, todayInTz } from '../utils/time';
import { statusLabel } from '../utils/status';
import { useAuthStore } from '../store/authStore';

const STATUS_STYLES = {
  CONFIRMED: 'bg-green-100 text-green-700',
  PENDING: 'bg-amber-100 text-amber-700',
  WAITING: 'bg-blue-100 text-blue-700',
  CALLED: 'bg-green-100 text-green-700',
  IN_SERVICE: 'bg-brand-100 text-brand-700',
  SKIPPED: 'bg-amber-100 text-amber-700',
  CANCELLED: 'bg-red-100 text-red-700',
  RESCHEDULED: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-slate-100 text-slate-600',
  NO_SHOW: 'bg-slate-100 text-slate-500',
};

export default function CustomerDashboard() {
  const user = useAuthStore((state) => state.user);
  const [appointments, setAppointments] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reschedulingId, setReschedulingId] = useState(null);
  const [notice, setNotice] = useState('');

  const load = () => {
    setError('');
    client
      .get('/appointments/me')
      .then(({ data }) => setAppointments(data.data))
      .catch((err) => setError(getErrorMessage(err)));
  };

  useEffect(load, []);

  // The assistant can book/cancel/reschedule for the user: keep the list current.
  useEffect(() => {
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, []);

  const handleCancel = async (id) => {
    if (!window.confirm('Cancel this appointment? This cannot be undone.')) return;
    setBusyId(id);
    setActionError('');
    try {
      await client.delete(`/appointments/${id}`);
      load();
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const byTime = (a, b) => new Date(a.slot.startTime) - new Date(b.slot.startTime);
  const now = Date.now();
  const active = appointments?.filter((a) => ['CONFIRMED', 'PENDING'].includes(a.status)) || [];
  const upcoming = active
    .filter((a) => new Date(a.slot.startTime).getTime() > now)
    .sort(byTime);
  const liveQueue = active
    .filter((a) => (
      new Date(a.slot.startTime).getTime() <= now
      && ['WAITING', 'CALLED', 'IN_SERVICE'].includes(a.queueEntry?.status)
    ))
    .sort(byTime);
  const liveQueueIds = new Set(liveQueue.map((a) => a.id));
  const needsAttention = active
    .filter((a) => (
      new Date(a.slot.startTime).getTime() <= now
      && !liveQueueIds.has(a.id)
    ))
    .sort(byTime);
  const past = (appointments?.filter((a) => !['CONFIRMED', 'PENDING'].includes(a.status)) || []).sort((a, b) => byTime(b, a));
  const completedCount = past.filter((a) => a.status === 'COMPLETED').length;
  const cancelledCount = past.filter((a) => ['CANCELLED', 'NO_SHOW'].includes(a.status)).length;
  const nextAppointment = liveQueue[0] || upcoming[0];
  const nextIsLiveQueue = liveQueue.length > 0;

  const renderAppointmentCard = (a) => (
    <article key={a.id} className="card transition-shadow hover:shadow-md" data-testid="appointment-card">
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">{a.service.name}</h3>
            <span className={`badge ${STATUS_STYLES[a.status]}`} aria-label={`Status: ${statusLabel(a.status)}`}>{statusLabel(a.status)}</span>
            {liveQueueIds.has(a.id) && (
              <span className={`badge ${STATUS_STYLES[a.queueEntry.status]}`}>
                Queue: {statusLabel(a.queueEntry.status)}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">{a.service.organization.name}</p>
          <p className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-slate-700">
            <CalendarIcon />
            {formatDateTime(a.slot.startTime, a.service.organization.timezone)}
          </p>
          {a.queueEntry && <p className="mt-2 inline-flex rounded-md bg-brand-50 px-2.5 py-1 text-sm font-semibold text-brand-700">Queue token · {a.queueEntry.tokenLabel}</p>}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 md:flex md:flex-wrap md:justify-end">
          <Link to={`/queue/${a.id}`} className="btn-secondary">Track queue</Link>
          <button
            className="btn-secondary"
            disabled={busyId === a.id}
            onClick={() => { setNotice(''); setReschedulingId(reschedulingId === a.id ? null : a.id); }}
            aria-expanded={reschedulingId === a.id}
          >
            Reschedule
          </button>
          <button className="btn-danger" disabled={busyId === a.id} onClick={() => handleCancel(a.id)}>
            {busyId === a.id ? 'Cancelling…' : 'Cancel'}
          </button>
        </div>
      </div>
      {reschedulingId === a.id && (
        <ReschedulePanel
          appointment={a}
          onClose={() => setReschedulingId(null)}
          onDone={(token) => {
            setReschedulingId(null);
            setNotice(`Rescheduled. Your new token is ${token}.`);
            load();
          }}
        />
      )}
    </article>
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9">
      <header className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-brand-700">CUSTOMER DASHBOARD</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}
          </h1>
          <p className="mt-1 text-sm text-slate-500">Manage your visits and keep track of what&apos;s next.</p>
        </div>
        <Link to="/book" className="btn-primary w-full gap-2 sm:w-auto">
          <PlusIcon />
          Book an appointment
        </Link>
      </header>

      <section aria-label="Appointment statistics" className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Upcoming appointments" value={upcoming.length} detail="Future confirmed and pending" icon={<CalendarIcon />} />
        <StatCard label="Completed visits" value={completedCount} detail="Your visit history" icon={<CheckIcon />} />
        <StatCard label="Cancelled or missed" value={cancelledCount} detail="Past appointments" icon={<ClockIcon />} />
      </section>

      {nextAppointment && (
        <section aria-label={nextIsLiveQueue ? 'Active queue appointment' : 'Next appointment'} className="relative mb-8 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 to-brand-600 p-5 text-white shadow-md sm:p-7">
          <div className="pointer-events-none absolute -right-10 -top-20 h-56 w-56 rounded-full border-[32px] border-white/10" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-blue-100">{nextIsLiveQueue ? 'LIVE QUEUE' : 'UP NEXT'}</p>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">{nextAppointment.service.name}</h2>
              <p className="mt-1 text-sm text-blue-100">{nextAppointment.service.organization.name}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                {nextIsLiveQueue ? (
                  <span className="font-medium">{statusLabel(nextAppointment.queueEntry.status)}</span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <CalendarIcon />
                    {formatDateTime(nextAppointment.slot.startTime, nextAppointment.service.organization.timezone)}
                  </span>
                )}
                {nextAppointment.queueEntry && (
                  <span className="rounded-full bg-white/15 px-3 py-1 font-semibold">Token {nextAppointment.queueEntry.tokenLabel}</span>
                )}
              </div>
            </div>
            <Link to={`/queue/${nextAppointment.id}`} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-brand-700 shadow-sm transition hover:bg-blue-50">
              Track live queue
              <ArrowRightIcon />
            </Link>
          </div>
        </section>
      )}

      <div className="mb-4">
        <h2 className="text-lg font-bold text-slate-900">My appointments</h2>
        <p className="mt-0.5 text-sm text-slate-500">Future bookings, live queue visits, and your visit history.</p>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          <button type="button" className="shrink-0 font-semibold underline" onClick={load}>Try again</button>
        </div>
      )}
      {actionError && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{actionError}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>}

      {appointments === null && !error && (
        <div role="status" className="card flex items-center gap-3 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          Loading your appointments…
        </div>
      )}

      {appointments && active.length === 0 && (
        <div className="card mb-6 flex flex-col items-center px-5 py-10 text-center">
          <div className="mb-3 rounded-full bg-brand-50 p-3 text-brand-700"><CalendarIcon /></div>
          <h3 className="font-semibold text-slate-900">Nothing scheduled just yet</h3>
          <p className="mt-1 max-w-sm text-sm text-slate-500">Choose a service and a time that works for you. Your appointment will appear here.</p>
          <Link to="/book" className="btn-primary mt-5">Find an appointment</Link>
        </div>
      )}

      {upcoming.length > 0 && (
        <section aria-label="Upcoming bookings" className="space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Upcoming bookings</h3>
          {upcoming.map(renderAppointmentCard)}
        </section>
      )}

      {liveQueue.length > 0 && (
        <section aria-label="Live queue appointments" className="mt-6 space-y-3">
          <div>
            <h3 className="text-base font-semibold text-slate-800">Live queue</h3>
            <p className="mt-0.5 text-sm text-slate-500">These appointments are still active in a queue.</p>
          </div>
          {liveQueue.map(renderAppointmentCard)}
        </section>
      )}

      {needsAttention.length > 0 && (
        <section aria-label="Past-time active appointments" className="mt-6 space-y-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            These appointments are still marked active, but their scheduled time has passed. Check the queue status or contact the organization.
          </div>
          {needsAttention.map(renderAppointmentCard)}
        </section>
      )}

      {past.length > 0 && (
        <section className="mt-9">
          <div className="mb-3">
            <h2 className="text-lg font-bold text-slate-900">Appointment history</h2>
            <p className="mt-0.5 text-sm text-slate-500">Completed, cancelled, and missed visits.</p>
          </div>
          <div className="space-y-2">
            {past.map((a) => (
              <article key={a.id} className="card flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h3 className="font-medium text-slate-800">{a.service.name}</h3>
                  <p className="mt-1 text-sm text-slate-500">{a.service.organization.name} · {formatDate(a.slot.startTime, a.service.organization.timezone)}</p>
                </div>
                <span className={`badge w-fit ${STATUS_STYLES[a.status]}`}>{statusLabel(a.status)}</span>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function StatCard({ label, value, detail, icon }) {
  return (
    <article className="card flex items-center gap-4 p-4 sm:p-5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <div className="mt-0.5">
          <p className="text-2xl font-bold tracking-tight text-slate-900">{value}</p>
          <p className="mt-0.5 text-xs text-slate-400">{detail}</p>
        </div>
      </div>
    </article>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="m5 12.5 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 12h14m-6-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Inline reschedule: pick a new date and an open slot for the same service.
 * The server enforces the rules (same service, not past, not full); this just
 * shows real availability and surfaces any rejection.
 */
function ReschedulePanel({ appointment, onClose, onDone }) {
  const tz = appointment.service.organization.timezone;
  // Start on the appointment's own day (most people move by a few hours), but
  // never before today.
  const [date, setDate] = useState(() => {
    const current = dateInTz(appointment.slot.startTime, tz);
    const today = todayInTz(tz);
    return current < today ? today : current;
  });
  const [slots, setSlots] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const slotsRequestId = useRef(0);

  const loadSlots = useCallback((clearError = false) => {
    const requestId = slotsRequestId.current + 1;
    slotsRequestId.current = requestId;
    setSlots(null);
    setSelected(null);
    if (clearError) setError('');
    setLoadingSlots(true);
    client
      .get('/slots', { params: { serviceId: appointment.serviceId, date } })
      .then(({ data }) => {
        if (requestId === slotsRequestId.current) setSlots(data.data);
      })
      .catch((err) => {
        if (requestId === slotsRequestId.current) setError(getErrorMessage(err));
      })
      .finally(() => {
        if (requestId === slotsRequestId.current) setLoadingSlots(false);
      });
  }, [appointment.serviceId, date]);
  useEffect(() => loadSlots(true), [loadSlots]);

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await client.patch(`/appointments/${appointment.id}`, { newSlotId: selected.id });
      onDone(data.data.token);
    } catch (err) {
      setError(getErrorMessage(err));
      loadSlots();
    } finally {
      setBusy(false);
    }
  };

  const options = (slots || []).filter((s) => s.id !== appointment.slotId);

  return (
    <div className="mt-4 border-t border-slate-100 pt-4" data-testid="reschedule-panel">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor={`resched-date-${appointment.id}`}>New date</label>
          <input id={`resched-date-${appointment.id}`} type="date" className="input" min={todayInTz(tz)} value={date} onChange={(e) => { setError(''); setDate(e.target.value); }} />
        </div>
        <p className="pb-2 text-xs text-slate-400">Times in {tz.replace('_', ' ')} time.</p>
      </div>
      {error && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-red-600">
          {error}
          {slots === null && <button type="button" className="font-semibold underline" onClick={() => loadSlots(true)} disabled={loadingSlots}>Try again</button>}
        </p>
      )}
      {loadingSlots && <p role="status" className="mt-3 text-sm text-slate-500">Loading slots…</p>}
      {slots && (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {options.map((slot) => (
            <button
              key={slot.id}
              disabled={slot.availableCapacity <= 0 || busy}
              onClick={() => { setError(''); setSelected(slot); }}
              aria-pressed={selected?.id === slot.id}
              className={`rounded-lg border px-2 py-2 text-sm hover:border-brand-500 disabled:cursor-not-allowed disabled:opacity-40 ${selected?.id === slot.id ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500' : 'border-slate-200 bg-white'}`}
            >
              {formatTime(slot.startTime, tz)}
              <span className="block text-xs text-slate-400">{slot.isPast ? 'Passed' : slot.availableCapacity > 0 ? `${slot.availableCapacity} open` : 'Full'}</span>
            </button>
          ))}
          {options.length === 0 && <p className="col-span-full text-sm text-slate-500">No other slots on this date.</p>}
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button className="btn-primary" disabled={!selected || busy} onClick={confirm}>
          {busy ? 'Rescheduling…' : selected ? `Move to ${formatTime(selected.startTime, tz)}` : 'Choose a time'}
        </button>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>Close</button>
      </div>
      <p className="mt-2 text-xs text-slate-400">You&apos;ll get a new token for the new time.</p>
    </div>
  );
}

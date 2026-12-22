import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { DATA_CHANGED_EVENT } from '../components/ChatWidget';
import { dateInTz, formatDate, formatDateTime, formatTime, todayInTz } from '../utils/time';
import { statusLabel } from '../utils/status';

const STATUS_STYLES = {
  CONFIRMED: 'bg-green-100 text-green-700',
  PENDING: 'bg-amber-100 text-amber-700',
  CANCELLED: 'bg-red-100 text-red-700',
  RESCHEDULED: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-slate-100 text-slate-600',
  NO_SHOW: 'bg-slate-100 text-slate-500',
};

export default function CustomerDashboard() {
  const [appointments, setAppointments] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reschedulingId, setReschedulingId] = useState(null);
  const [notice, setNotice] = useState('');

  const load = () => {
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
  // Upcoming: soonest first. History: most recent first.
  const active = (appointments?.filter((a) => ['CONFIRMED', 'PENDING'].includes(a.status)) || []).sort(byTime);
  const past = (appointments?.filter((a) => !['CONFIRMED', 'PENDING'].includes(a.status)) || []).sort((a, b) => byTime(b, a));

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">My appointments</h1>
        <Link to="/book" className="btn-primary">Book new appointment</Link>
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      {actionError && <p role="alert" className="mb-4 text-sm text-red-600">{actionError}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>}

      {appointments === null && !error && <p className="text-sm text-slate-500">Loading your appointments…</p>}

      {appointments && active.length === 0 && (
        <div className="card mb-8 text-center text-slate-500">
          No upcoming appointments yet. <Link to="/book" className="text-brand-600 hover:underline">Book one now</Link>.
        </div>
      )}

      <div className="space-y-4">
        {active.map((a) => (
          <div key={a.id} className="card" data-testid="appointment-card">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-medium">{a.service.name}</h2>
                  <span className={`badge ${STATUS_STYLES[a.status]}`}>{statusLabel(a.status)}</span>
                </div>
                <p className="text-sm text-slate-500">{a.service.organization.name}</p>
                <p className="text-sm text-slate-500">{formatDateTime(a.slot.startTime, a.service.organization.timezone)}</p>
                {a.queueEntry && <p className="mt-1 text-sm font-medium text-brand-700">Token {a.queueEntry.tokenLabel}</p>}
              </div>
              <div className="flex flex-col gap-2">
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
          </div>
        ))}
      </div>

      {past.length > 0 && (
        <div className="mt-10">
          <h2 className="mb-3 text-lg font-semibold text-slate-700">History</h2>
          <div className="space-y-2">
            {past.map((a) => (
              <div key={a.id} className="card flex items-center justify-between py-3">
                <div>
                  <span className="font-medium">{a.service.name}</span>
                  <span className="ml-2 text-sm text-slate-500">{formatDate(a.slot.startTime, a.service.organization.timezone)}</span>
                </div>
                <span className={`badge ${STATUS_STYLES[a.status]}`}>{statusLabel(a.status)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadSlots = () => {
    setSlots(null);
    setSelected(null);
    client
      .get('/slots', { params: { serviceId: appointment.serviceId, date } })
      .then(({ data }) => setSlots(data.data))
      .catch((err) => setError(getErrorMessage(err)));
  };
  useEffect(loadSlots, [date]);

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
          <input id={`resched-date-${appointment.id}`} type="date" className="input" min={todayInTz(tz)} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <p className="pb-2 text-xs text-slate-400">Times in {tz.replace('_', ' ')} time.</p>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {slots === null && !error && <p className="mt-3 text-sm text-slate-500">Loading slots…</p>}
      {slots && (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {options.map((slot) => (
            <button
              key={slot.id}
              disabled={slot.availableCapacity <= 0 || busy}
              onClick={() => setSelected(slot)}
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

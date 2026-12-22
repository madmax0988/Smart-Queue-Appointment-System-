import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { DATA_CHANGED_EVENT } from '../components/ChatWidget';
import { DEFAULT_TIMEZONE, formatDate, formatTime, todayInTz } from '../utils/time';

export default function Booking() {
  const [organizations, setOrganizations] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState(todayInTz());
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selected, setSelected] = useState(null); // slot awaiting confirmation
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);

  // Dates and slot times follow the selected organization's timezone.
  const timeZone = organizations.find((o) => o.id === orgId)?.timezone || DEFAULT_TIMEZONE;

  useEffect(() => {
    client.get('/organizations').then(({ data }) => setOrganizations(data.data)).catch((err) => setError(getErrorMessage(err)));
  }, []);

  useEffect(() => {
    if (!orgId) { setServices([]); return; }
    client.get('/services', { params: { organizationId: orgId } }).then(({ data }) => setServices(data.data)).catch((err) => setError(getErrorMessage(err)));
  }, [orgId]);

  const loadSlots = () => {
    if (!serviceId || !date) { setSlots([]); return; }
    setLoadingSlots(true);
    client
      .get('/slots', { params: { serviceId, date } })
      .then(({ data }) => setSlots(data.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoadingSlots(false));
  };

  useEffect(() => {
    setSelected(null);
    loadSlots();
  }, [serviceId, date]);

  // The assistant may have booked something: show fresh availability.
  useEffect(() => {
    window.addEventListener(DATA_CHANGED_EVENT, loadSlots);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, loadSlots);
  });

  const selectedService = services.find((s) => s.id === serviceId);
  const selectedOrg = organizations.find((o) => o.id === orgId);

  const handleBook = async () => {
    if (!selected) return;
    setBooking(selected.id);
    setError('');
    try {
      const { data } = await client.post('/appointments', { serviceId, slotId: selected.id });
      setSuccess({ ...data.data, slot: selected, serviceName: selectedService?.name, orgName: selectedOrg?.name });
    } catch (err) {
      setError(getErrorMessage(err));
      setSelected(null);
      // The slot may have just been taken or passed: show fresh availability.
      if (err?.response?.status === 409) loadSlots();
    } finally {
      setBooking(null);
    }
  };

  if (success) {
    return (
      <div className="mx-auto mt-16 max-w-md text-center">
        <div className="card">
          <h1 className="text-2xl font-semibold text-green-700">Appointment confirmed!</h1>
          <p className="mt-2 text-slate-600">{success.serviceName} · {success.orgName}</p>
          <p className="text-sm text-slate-500">
            {formatDate(success.slot.startTime, timeZone)}, {formatTime(success.slot.startTime, timeZone)}
          </p>
          <p className="mt-4 text-slate-600">Your token is</p>
          <p className="mt-1 text-4xl font-bold text-brand-700">{success.token}</p>
          <p className="mt-2 text-sm text-slate-500">Queue position: {success.position}</p>
          <Link className="btn-primary mt-6 w-full" to={`/queue/${success.appointment.id}`}>Track my queue</Link>
          <Link className="btn-secondary mt-2 w-full" to="/dashboard">Go to my appointments</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">Book an appointment</h1>
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="card space-y-4">
        <div>
          <label className="label">Organization</label>
          <select className="input" value={orgId} onChange={(e) => {
              const next = organizations.find((o) => o.id === e.target.value);
              setOrgId(e.target.value);
              setServiceId('');
              setDate(todayInTz(next?.timezone));
            }}>
            <option value="">Select an organization</option>
            {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>

        {orgId && (
          <div>
            <label className="label">Service</label>
            <select className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">Select a service</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} min)</option>)}
            </select>
          </div>
        )}

        {serviceId && (
          <div>
            <label className="label">Date</label>
            <input type="date" className="input" value={date} min={todayInTz(timeZone)} onChange={(e) => setDate(e.target.value)} />
          </div>
        )}
      </div>

      {serviceId && (
        <div className="mt-6">
          <h2 className="mb-1 text-lg font-semibold">Available time slots</h2>
          <p className="mb-3 text-xs text-slate-400">Times shown in {timeZone.replace('_', ' ')} time.</p>
          {loadingSlots && <p className="text-sm text-slate-500">Loading slots…</p>}
          {!loadingSlots && slots.length === 0 && <p className="text-sm text-slate-500">No slots available for this date. Try another date.</p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {slots.map((slot) => (
              <button
                key={slot.id}
                disabled={slot.availableCapacity <= 0 || booking !== null}
                onClick={() => { setError(''); setSelected(slot); }}
                aria-pressed={selected?.id === slot.id}
                className={`rounded-lg border px-3 py-3 text-sm shadow-sm hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40 ${selected?.id === slot.id ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500' : 'border-slate-200 bg-white'}`}
              >
                <div className="font-medium">{formatTime(slot.startTime, timeZone)}</div>
                <div className="text-xs text-slate-400">
                  {booking === slot.id ? 'Booking…' : slot.isPast ? 'Passed' : slot.availableCapacity > 0 ? `${slot.availableCapacity} open` : 'Full'}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {selected && (
        <div className="card mt-6 border-brand-500" role="region" aria-label="Confirm your booking" data-testid="confirm-booking">
          <h2 className="text-lg font-semibold">Confirm your booking</h2>
          <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-slate-400">Where</dt><dd>{selectedOrg?.name}</dd>
            <dt className="text-slate-400">Service</dt><dd>{selectedService?.name} ({selectedService?.durationMinutes} min)</dd>
            <dt className="text-slate-400">When</dt>
            <dd>{formatDate(selected.startTime, timeZone)}, {formatTime(selected.startTime, timeZone)} <span className="text-slate-400">({timeZone.replace('_', ' ')})</span></dd>
          </dl>
          <div className="mt-4 flex gap-2">
            <button className="btn-primary" disabled={booking !== null} onClick={handleBook}>
              {booking ? 'Booking…' : 'Confirm booking'}
            </button>
            <button className="btn-secondary" disabled={booking !== null} onClick={() => setSelected(null)}>Choose another time</button>
          </div>
        </div>
      )}
    </div>
  );
}

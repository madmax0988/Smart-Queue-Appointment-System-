import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import client, { getErrorMessage } from '../api/client';
import { DATA_CHANGED_EVENT } from '../components/ChatWidget';
import { DEFAULT_TIMEZONE, formatDate, formatTime, todayInTz } from '../utils/time';

export default function Booking() {
  const [organizations, setOrganizations] = useState([]);
  const [loadingOrganizations, setLoadingOrganizations] = useState(true);
  const [orgId, setOrgId] = useState('');
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState(todayInTz());
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selected, setSelected] = useState(null); // slot awaiting confirmation
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);
  const slotsRequestId = useRef(0);
  const organizationsRequestId = useRef(0);
  const servicesRequestId = useRef(0);

  // Dates and slot times follow the selected organization's timezone.
  const timeZone = organizations.find((o) => o.id === orgId)?.timezone || DEFAULT_TIMEZONE;

  const loadOrganizations = useCallback(() => {
    const requestId = organizationsRequestId.current + 1;
    organizationsRequestId.current = requestId;
    setLoadingOrganizations(true);
    setError('');
    client
      .get('/organizations')
      .then(({ data }) => {
        if (requestId === organizationsRequestId.current) setOrganizations(data.data);
      })
      .catch((err) => {
        if (requestId === organizationsRequestId.current) setError(getErrorMessage(err));
      })
      .finally(() => {
        if (requestId === organizationsRequestId.current) setLoadingOrganizations(false);
      });
  }, []);

  useEffect(() => {
    loadOrganizations();
    return () => { organizationsRequestId.current += 1; };
  }, [loadOrganizations]);

  const loadServices = useCallback(() => {
    if (!orgId) {
      setServices([]);
      setLoadingServices(false);
      return;
    }
    const requestId = servicesRequestId.current + 1;
    servicesRequestId.current = requestId;
    setLoadingServices(true);
    setError('');
    client
      .get('/services', { params: { organizationId: orgId } })
      .then(({ data }) => {
        if (requestId === servicesRequestId.current) setServices(data.data);
      })
      .catch((err) => {
        if (requestId === servicesRequestId.current) setError(getErrorMessage(err));
      })
      .finally(() => {
        if (requestId === servicesRequestId.current) setLoadingServices(false);
      });
  }, [orgId]);

  useEffect(() => {
    if (!orgId) {
      setServices([]);
      setLoadingServices(false);
      return undefined;
    }
    loadServices();
    return () => { servicesRequestId.current += 1; };
  }, [orgId, loadServices]);

  const loadSlots = useCallback(() => {
    const requestId = slotsRequestId.current + 1;
    slotsRequestId.current = requestId;
    if (!serviceId || !date) { setSlots([]); setLoadingSlots(false); return; }
    setLoadingSlots(true);
    client
      .get('/slots', { params: { serviceId, date } })
      .then(({ data }) => {
        if (requestId === slotsRequestId.current) setSlots(data.data);
      })
      .catch((err) => {
        if (requestId === slotsRequestId.current) setError(getErrorMessage(err));
      })
      .finally(() => {
        if (requestId === slotsRequestId.current) setLoadingSlots(false);
      });
  }, [serviceId, date]);

  useEffect(() => {
    setSelected(null);
    loadSlots();
  }, [loadSlots]);

  // The assistant may have booked something: show fresh availability.
  useEffect(() => {
    window.addEventListener(DATA_CHANGED_EVENT, loadSlots);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, loadSlots);
  }, [loadSlots]);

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
      <main className="mx-auto max-w-xl px-4 py-10 sm:px-6 sm:py-16">
        <section className="card p-6 text-center sm:p-9">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-700"><SuccessIcon /></div>
          <p className="mt-5 text-sm font-semibold text-green-700">BOOKING COMPLETE</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Appointment confirmed</h1>
          <p className="mt-2 text-slate-600">{success.serviceName} · {success.orgName}</p>
          <p className="text-sm text-slate-500">{formatDate(success.slot.startTime, timeZone)}, {formatTime(success.slot.startTime, timeZone)}</p>
          <div className="mt-6 rounded-xl bg-brand-50 px-5 py-4">
            <p className="text-sm font-medium text-brand-700">Your queue token</p>
            <p className="mt-1 text-4xl font-bold tracking-tight text-brand-700">{success.token}</p>
            <p className="mt-1 text-sm text-slate-600">Queue position: {success.position}</p>
          </div>
          <Link className="btn-primary mt-6 w-full" to={`/queue/${success.appointment.id}`}>Track my queue</Link>
          <Link className="btn-secondary mt-2 w-full" to="/dashboard">Go to my appointments</Link>
        </section>
      </main>
    );
  }

  const activeStep = !orgId ? 0 : !serviceId ? 1 : selected ? 3 : 2;

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-9">
      <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
        <span aria-hidden="true">&larr;</span> Back to appointments
      </Link>
      <header className="mb-6 mt-5">
        <p className="text-sm font-semibold text-brand-700">BOOK ONLINE</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Book an appointment</h1>
        <p className="mt-1 text-sm text-slate-500">Choose a location, service, and a time that works for you.</p>
      </header>

      <BookingSteps activeStep={activeStep} />
      {error && (
        <div role="alert" className="mb-5 flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          {!orgId && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={loadOrganizations}>
              Try again
            </button>
          )}
          {orgId && !serviceId && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={loadServices}>
              Try again
            </button>
          )}
          {serviceId && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={() => { setError(''); loadSlots(); }}>
              Refresh availability
            </button>
          )}
        </div>
      )}

      <section className="card space-y-5 sm:p-6">
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <label className="label mb-0" htmlFor="booking-organization">Choose an organization</label>
            {orgId && <span className="text-xs font-medium text-green-700">Selected</span>}
          </div>
          <select
            id="booking-organization"
            className="input"
            value={orgId}
            disabled={loadingOrganizations}
            onChange={(e) => {
              const next = organizations.find((o) => o.id === e.target.value);
              setError('');
              setOrgId(e.target.value);
              setServiceId('');
              setDate(todayInTz(next?.timezone));
            }}
          >
            <option value="">{loadingOrganizations ? 'Loading organizations…' : 'Select an organization'}</option>
            {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {!loadingOrganizations && organizations.length === 0 && !error && (
            <p className="mt-2 text-sm text-slate-500">No organizations are available right now.</p>
          )}
        </div>

        {orgId && (
          <div className="grid gap-5 border-t border-slate-100 pt-5 sm:grid-cols-2">
            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label className="label mb-0" htmlFor="booking-service">Choose a service</label>
                {serviceId && <span className="text-xs font-medium text-green-700">Selected</span>}
              </div>
              <select id="booking-service" className="input" value={serviceId} disabled={loadingServices} onChange={(e) => { setError(''); setServiceId(e.target.value); }}>
                <option value="">{loadingServices ? 'Loading services…' : 'Select a service'}</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} min)</option>)}
              </select>
              {!loadingServices && !error && services.length === 0 && (
                <p className="mt-2 text-sm text-slate-500">No services are available at this organization.</p>
              )}
            </div>
            {serviceId && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label className="label mb-0" htmlFor="booking-date">Choose a date</label>
                  <span className="text-xs text-slate-400">{timeZone.replace('_', ' ')}</span>
                </div>
                <input id="booking-date" type="date" className="input" value={date} min={todayInTz(timeZone)} onChange={(e) => { setError(''); setDate(e.target.value); }} />
              </div>
            )}
          </div>
        )}
      </section>

      {serviceId && (
        <section aria-label="Available appointment times" className="mt-6">
          <div className="mb-3">
            <h2 className="text-lg font-bold text-slate-900">Available times</h2>
            <p className="mt-0.5 text-sm text-slate-500">Times shown in {timeZone.replace('_', ' ')} time.</p>
          </div>
          {loadingSlots && (
            <div role="status" className="card flex items-center gap-3 text-sm text-slate-500">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
              Finding available times…
            </div>
          )}
          {!loadingSlots && !error && slots.length === 0 && (
            <div className="card flex flex-col items-center px-5 py-8 text-center">
              <div className="rounded-full bg-brand-50 p-3 text-brand-700"><CalendarIcon /></div>
              <h3 className="mt-3 font-semibold text-slate-900">No times available for this date</h3>
              <p className="mt-1 text-sm text-slate-500">Choose another date to see more appointment times.</p>
            </div>
          )}
          {!loadingSlots && slots.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {slots.map((slot) => (
              <button
                key={slot.id}
                disabled={slot.availableCapacity <= 0 || booking !== null}
                onClick={() => { setError(''); setSelected(slot); }}
                aria-pressed={selected?.id === slot.id}
                className={`rounded-xl border px-3 py-4 text-left transition hover:border-brand-400 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 ${selected?.id === slot.id ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500/30' : 'border-slate-200 bg-white'}`}
              >
                <div className="font-semibold text-slate-900">{formatTime(slot.startTime, timeZone)}</div>
                <div className={`mt-1 text-xs ${slot.availableCapacity > 0 && !slot.isPast ? 'text-slate-500' : 'text-slate-400'}`}>
                  {booking === slot.id ? 'Booking…' : slot.isPast ? 'Passed' : slot.availableCapacity > 0 ? `${slot.availableCapacity} open` : 'Full'}
                </div>
              </button>
            ))}
            </div>
          )}
        </section>
      )}

      {selected && (
        <section className="card mt-6 border-brand-200 bg-brand-50/40" role="region" aria-label="Confirm your booking" data-testid="confirm-booking">
          <h2 className="text-lg font-bold text-slate-900">Review your appointment</h2>
          <dl className="mt-4 grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">Location</dt><dd className="font-medium text-slate-800">{selectedOrg?.name}</dd>
            <dt className="text-slate-500">Service</dt><dd className="font-medium text-slate-800">{selectedService?.name} ({selectedService?.durationMinutes} min)</dd>
            <dt className="text-slate-500">When</dt>
            <dd className="font-medium text-slate-800">{formatDate(selected.startTime, timeZone)}, {formatTime(selected.startTime, timeZone)} <span className="font-normal text-slate-500">({timeZone.replace('_', ' ')})</span></dd>
          </dl>
          <div className="mt-5 grid gap-2 sm:flex">
            <button className="btn-primary sm:min-w-44" disabled={booking !== null} onClick={handleBook}>
              {booking ? 'Booking…' : 'Confirm booking'}
            </button>
            <button className="btn-secondary" disabled={booking !== null} onClick={() => setSelected(null)}>Choose another time</button>
          </div>
        </section>
      )}
    </main>
  );
}

function BookingSteps({ activeStep }) {
  const steps = ['Organization', 'Service', 'Time'];
  return (
    <ol aria-label="Booking steps" className="mb-6 grid grid-cols-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      {steps.map((step, index) => {
        const complete = index < activeStep;
        const current = index === activeStep;
        return (
          <li key={step} className="flex items-center justify-center gap-2 text-center">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${complete || current ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
              {complete ? '✓' : index + 1}
            </span>
            <span className={`text-xs font-semibold sm:text-sm ${current ? 'text-brand-700' : complete ? 'text-slate-700' : 'text-slate-400'}`}>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" strokeLinecap="round" />
    </svg>
  );
}

function SuccessIcon() {
  return (
    <svg aria-hidden="true" className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m5 12.5 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="10" />
    </svg>
  );
}

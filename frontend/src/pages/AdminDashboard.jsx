import { useCallback, useEffect, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { DEFAULT_TIMEZONE, todayInTz } from '../utils/time';
import { DailyChart, StatusBar, Legend } from '../components/charts';

export default function AdminDashboard() {
  const [tab, setTab] = useState('analytics');

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">Admin dashboard</h1>
      <nav className="mb-6 flex gap-2 overflow-x-auto border-b border-slate-200" aria-label="Admin sections">
        {['analytics', 'organizations', 'services', 'staff', 'slots'].map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-current={tab === t ? 'page' : undefined}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium capitalize ${tab === t ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
          >
            {t}
          </button>
        ))}
      </nav>

      {tab === 'analytics' && <Analytics />}
      {tab === 'organizations' && <Organizations />}
      {tab === 'services' && <Services />}
      {tab === 'staff' && <Staff />}
      {tab === 'slots' && <SlotGenerator />}
    </div>
  );
}

const addDaysYmd = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function Analytics() {
  const today = todayInTz();
  const [orgs, setOrgs] = useState([]);
  const [filters, setFilters] = useState({ organizationId: '', from: addDaysYmd(today, -29), to: today });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [organizationError, setOrganizationError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadOrganizations = useCallback(() => {
    setOrganizationError('');
    client
      .get('/organizations')
      .then((r) => setOrgs(r.data.data))
      .catch((err) => setOrganizationError(getErrorMessage(err)));
  }, []);
  useEffect(() => { loadOrganizations(); }, [loadOrganizations]);

  const invalid = !filters.from || !filters.to || filters.from > filters.to;

  useEffect(() => {
    if (invalid) return undefined;
    let stale = false; // ignore a slower, older response arriving after a newer one
    setLoading(true);
    setError('');
    const params = { from: filters.from, to: filters.to };
    if (filters.organizationId) params.organizationId = filters.organizationId;
    client
      .get('/admin/analytics', { params })
      .then((r) => { if (!stale) setData(r.data.data); })
      .catch((err) => { if (!stale) setError(getErrorMessage(err)); })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [filters, invalid]);

  const preset = (days) => setFilters((f) => ({ ...f, from: addDaysYmd(today, -(days - 1)), to: today }));
  const activePreset = [7, 30, 90].find((d) => filters.to === today && filters.from === addDaysYmd(today, -(d - 1)));

  const cards = data && [
    { label: 'Appointments', value: data.totalAppointments },
    { label: 'Completed', value: data.completed, sub: `${data.completionRate}% of all` },
    { label: 'Cancelled', value: data.cancelled, sub: `${data.cancellationRate}% of all` },
    { label: 'No-shows', value: data.noShow, sub: `${data.noShowRate}% of attended + missed` },
    { label: 'Avg. wait (min)', value: data.avgWaitMinutes },
    { label: 'Waiting right now', value: data.waiting },
  ];

  return (
    <div>
      {organizationError && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{organizationError}</span>
          <button type="button" className="shrink-0 font-semibold underline" onClick={loadOrganizations}>Retry organizations</button>
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="an-org">Organization</label>
          <select id="an-org" className="input" value={filters.organizationId} onChange={(e) => setFilters({ ...filters, organizationId: e.target.value })}>
            <option value="">All organizations</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="an-from">From</label>
          <input id="an-from" className="input" type="date" max={filters.to || undefined} value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="an-to">To</label>
          <input id="an-to" className="input" type="date" min={filters.from || undefined} value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div>
        <div className="flex gap-1" role="group" aria-label="Quick ranges">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={activePreset === d}
              onClick={() => preset(d)}
              className={`rounded-lg border px-3 py-2 text-sm ${activePreset === d ? 'border-brand-600 bg-brand-50 font-medium text-brand-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {invalid && <p role="alert" className="text-sm text-red-600">Choose a start date that is on or before the end date.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!data && loading && !invalid && <p className="text-sm text-slate-500">Loading analytics…</p>}

      {data && (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {cards.map((c) => (
              <div key={c.label} className="card text-center">
                <p className="text-xs uppercase tracking-wide text-slate-400">{c.label}</p>
                <p className="mt-2 text-3xl font-bold text-slate-800">{c.value}</p>
                {c.sub && <p className="mt-1 text-xs text-slate-400">{c.sub}</p>}
              </div>
            ))}
          </div>

          <div className="card mt-6">
            <h2 className="mb-3 font-semibold">Appointments per day</h2>
            <Legend totals={data} />
            <div className="mt-3"><DailyChart daily={data.daily} /></div>
          </div>

          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <div className="card min-w-0">
              <h2 className="mb-3 font-semibold">Outcome split</h2>
              <StatusBar totals={data} />
            </div>
            <div className="card min-w-0">
              <h2 className="mb-3 font-semibold">By service</h2>
              {data.byService.length === 0 ? (
                <p className="text-sm text-slate-500">No appointments in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                <table className="w-full min-w-[380px] text-left text-sm">
                  <thead className="text-xs text-slate-400">
                    <tr><th className="py-1 font-medium">Service</th><th className="py-1 font-medium">Total</th><th className="py-1 font-medium">Done</th><th className="py-1 font-medium">Cancelled</th><th className="py-1 font-medium">No-show</th></tr>
                  </thead>
                  <tbody>
                    {data.byService.map((s) => (
                      <tr key={s.serviceId} className="border-t border-slate-100">
                        <td className="py-1.5 pr-2">{s.name}</td><td>{s.total}</td><td>{s.completed}</td><td>{s.cancelled}</td><td>{s.noShow}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Organizations() {
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: '', description: '', address: '', operatingHours: '', timezone: DEFAULT_TIMEZONE });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    setLoading(true);
    client.get('/organizations').then((r) => setOrgs(r.data.data)).catch((err) => setError(getErrorMessage(err))).finally(() => setLoading(false));
  };
  useEffect(load, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await client.post('/organizations', form);
      setForm({ name: '', description: '', address: '', operatingHours: '', timezone: DEFAULT_TIMEZONE });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <div className="card">
        <h2 className="mb-4 font-semibold">Create organization</h2>
        <form onSubmit={submit} className="space-y-3">
          <input className="input" placeholder="Name" required disabled={submitting} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="Description" disabled={submitting} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <input className="input" placeholder="Address" disabled={submitting} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input className="input" placeholder="Operating hours" disabled={submitting} value={form.operatingHours} onChange={(e) => setForm({ ...form, operatingHours: e.target.value })} />
          <div>
            <input className="input" placeholder="Timezone (e.g. Asia/Kolkata)" required disabled={submitting} value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value.trim() })} />
            <p className="mt-1 text-xs text-slate-400">IANA name. Slot hours and queue days follow this timezone.</p>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className="btn-primary w-full" type="submit" disabled={submitting}>{submitting ? 'Creating…' : 'Create'}</button>
        </form>
      </div>
      <div>
        <h2 className="mb-4 font-semibold">Organizations</h2>
        <div className="space-y-2">
          {loading && <p className="text-sm text-slate-500">Loading organizations…</p>}
          {!loading && orgs.length === 0 && <p className="text-sm text-slate-500">No organizations yet.</p>}
          {orgs.map((o) => (
            <ManagedRow
              key={o.id}
              noun="organization"
              name={o.name}
              fields={[
                { key: 'name', label: 'Name', required: true },
                { key: 'description', label: 'Description' },
                { key: 'address', label: 'Address' },
                { key: 'operatingHours', label: 'Operating hours' },
                { key: 'timezone', label: 'Timezone (IANA)', required: true, help: 'Changing this moves slot hours and queue days for this organization.' },
              ]}
              initial={o}
              onSave={async (values) => { await client.patch(`/organizations/${o.id}`, values); load(); }}
              onDelete={async () => { await client.delete(`/organizations/${o.id}`); load(); }}
              deleteWarning={`This also deletes its ${o.services.length} service(s), slots and history.`}
            >
              <p className="font-medium">{o.name}</p>
              <p className="text-sm text-slate-500">{o.services.length} service(s) · {o.timezone}</p>
            </ManagedRow>
          ))}
        </div>
      </div>
    </div>
  );
}

function Services() {
  const [orgs, setOrgs] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ organizationId: '', name: '', description: '', durationMinutes: 15, capacityPerSlot: 1 });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    Promise.all([client.get('/organizations'), client.get('/services')])
      .then(([organizationsResponse, servicesResponse]) => {
        setOrgs(organizationsResponse.data.data);
        setServices(servicesResponse.data.data);
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await client.post('/services', { ...form, durationMinutes: Number(form.durationMinutes), capacityPerSlot: Number(form.capacityPerSlot) });
      setForm({ organizationId: '', name: '', description: '', durationMinutes: 15, capacityPerSlot: 1 });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <div className="card">
        <h2 className="mb-4 font-semibold">Create service</h2>
        <form onSubmit={submit} className="space-y-3">
          <select className="input" required disabled={submitting} value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
            <option value="">Select organization</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <input className="input" placeholder="Name" required disabled={submitting} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="Description" disabled={submitting} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-3">
            <input className="input" type="number" min={5} placeholder="Duration (min)" disabled={submitting} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} />
            <input className="input" type="number" min={1} placeholder="Capacity/slot" disabled={submitting} value={form.capacityPerSlot} onChange={(e) => setForm({ ...form, capacityPerSlot: e.target.value })} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className="btn-primary w-full" type="submit" disabled={submitting}>{submitting ? 'Creating…' : 'Create'}</button>
        </form>
      </div>
      <div>
        <h2 className="mb-4 font-semibold">Services</h2>
        <div className="space-y-2">
          {loading && <p className="text-sm text-slate-500">Loading services…</p>}
          {!loading && services.length === 0 && <p className="text-sm text-slate-500">No services yet.</p>}
          {services.map((s) => (
            <ManagedRow
              key={s.id}
              noun="service"
              name={s.name}
              fields={[
                { key: 'name', label: 'Name', required: true },
                { key: 'description', label: 'Description' },
                { key: 'durationMinutes', label: 'Duration (min)', type: 'number', min: 5, max: 480, help: 'Applies to slots generated from now on.' },
                { key: 'capacityPerSlot', label: 'Capacity per slot', type: 'number', min: 1, max: 100, help: 'Applies to slots generated from now on.' },
              ]}
              initial={s}
              onSave={async (values) => { await client.patch(`/services/${s.id}`, values); load(); }}
              onDelete={async () => { await client.delete(`/services/${s.id}`); load(); }}
              deleteWarning="This also deletes its slots, queues and appointment history."
            >
              <p className="font-medium">{s.name}</p>
              <p className="text-sm text-slate-500">{s.organization.name} · {s.durationMinutes} min · capacity {s.capacityPerSlot}</p>
            </ManagedRow>
          ))}
        </div>
      </div>
    </div>
  );
}

function Staff() {
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: '', email: '', password: '', serviceIds: [] });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    Promise.all([client.get('/services'), client.get('/admin/staff')])
      .then(([servicesResponse, staffResponse]) => {
        setServices(servicesResponse.data.data);
        setStaff(staffResponse.data.data);
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggleService = (id) => {
    setForm((f) => ({
      ...f,
      serviceIds: f.serviceIds.includes(id) ? f.serviceIds.filter((s) => s !== id) : [...f.serviceIds, id],
    }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await client.post('/admin/staff', form);
      setSuccess('Staff account created.');
      setForm({ name: '', email: '', password: '', serviceIds: [] });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <div className="card">
        <h2 className="mb-4 font-semibold">Create staff account</h2>
        <form onSubmit={submit} className="space-y-3">
          <input className="input" placeholder="Name" required disabled={submitting} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" type="email" placeholder="Email" required disabled={submitting} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <div>
            <input className="input" type="password" placeholder="Password" required minLength={8} disabled={submitting} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <p className="mt-1 text-xs text-slate-400">At least 8 characters.</p>
          </div>
          <div>
            <p className="label">Assign services</p>
            <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {services.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.serviceIds.includes(s.id)} disabled={submitting} onChange={() => toggleService(s.id)} />
                  {s.name}
                </label>
              ))}
            </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {success && <p className="text-sm text-green-600">{success}</p>}
          <button className="btn-primary w-full" type="submit" disabled={submitting}>{submitting ? 'Creating…' : 'Create staff'}</button>
        </form>
      </div>
      <div>
        <h2 className="mb-4 font-semibold">Staff</h2>
        <div className="space-y-2">
          {loading && <p className="text-sm text-slate-500">Loading staff…</p>}
          {!loading && staff.length === 0 && <p className="text-sm text-slate-500">No staff accounts yet.</p>}
          {staff.map((s) => (
            <ManagedRow
              key={s.id}
              noun="staff account"
              name={s.name}
              fields={[
                { key: 'name', label: 'Name', required: true },
                { key: 'email', label: 'Email', type: 'email', required: true },
                { key: 'password', label: 'New password (optional)', type: 'password', minLength: 8, optional: true, help: 'Leave blank to keep the current password. Setting one signs them out everywhere.' },
              ]}
              initial={{ ...s, password: '' }}
              onSave={async (values) => { await client.patch(`/admin/staff/${s.id}`, values); load(); }}
              onDelete={async () => { await client.delete(`/admin/staff/${s.id}`); load(); }}
              deleteWarning="They will no longer be able to sign in."
            >
              <p className="font-medium">{s.name} <span className="text-xs text-slate-400">{s.email}</span></p>
              <StaffServices staff={s} allServices={services} onChange={load} />
            </ManagedRow>
          ))}
        </div>
      </div>
    </div>
  );
}

function SlotGenerator() {
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [form, setForm] = useState({ serviceId: '', date: todayInTz(), startHour: 9, endHour: 17 });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadServices = useCallback(() => {
    setLoadingServices(true);
    setError('');
    client
      .get('/services')
      .then((r) => setServices(r.data.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoadingServices(false));
  }, []);
  useEffect(() => { loadServices(); }, [loadServices]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const startHour = Number(form.startHour);
    const endHour = Number(form.endHour);
    if (startHour >= endHour) {
      setError('Start hour must be earlier than end hour.');
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await client.post('/slots/generate', { ...form, startHour, endHour });
      setMessage(`Created ${data.data.length} slot(s).`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card max-w-md">
      <h2 className="mb-4 font-semibold">Generate slots for a day</h2>
      <form onSubmit={submit} className="space-y-3">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <p>{error}</p>
            {services.length === 0 && <button type="button" className="mt-1 font-semibold underline" onClick={loadServices} disabled={loadingServices}>Retry services</button>}
          </div>
        )}
        <select className="input" required disabled={submitting || loadingServices} value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
          <option value="">{loadingServices ? 'Loading services…' : 'Select service'}</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input className="input" type="date" disabled={submitting} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        <div className="flex gap-3">
          <input className="input" type="number" min={0} max={23} disabled={submitting} value={form.startHour} onChange={(e) => setForm({ ...form, startHour: e.target.value })} />
          <input className="input" type="number" min={1} max={24} disabled={submitting} value={form.endHour} onChange={(e) => setForm({ ...form, endHour: e.target.value })} />
        </div>
        {message && <p className="text-sm text-green-600">{message}</p>}
        <button className="btn-primary w-full" type="submit" disabled={submitting}>{submitting ? 'Generating…' : 'Generate'}</button>
      </form>
    </div>
  );
}


/**
 * One list item with inline Edit and Delete. Delete needs a second, explicit
 * click and shows the server's reason if it is refused (e.g. upcoming bookings).
 */
function ManagedRow({ noun, name, fields, initial, onSave, onDelete, deleteWarning, children }) {
  const [mode, setMode] = useState('view'); // view | edit | confirm
  const [values, setValues] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = (next) => {
    setError('');
    if (next === 'edit') setValues(Object.fromEntries(fields.map((f) => [f.key, initial[f.key] ?? ''])));
    setMode(next);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {};
      for (const f of fields) {
        const v = values[f.key];
        if (f.optional && (v === '' || v == null)) continue; // untouched optional field
        payload[f.key] = f.type === 'number' ? Number(v) : typeof v === 'string' ? v.trim() : v;
      }
      await onSave(payload);
      setMode('view');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await onDelete();
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  if (mode === 'edit') {
    return (
      <form onSubmit={save} className="card space-y-3 py-3">
        {fields.map((f) => (
          <div key={f.key}>
            <label className="label" htmlFor={`${noun}-${f.key}-${name}`}>{f.label}</label>
            <input
              id={`${noun}-${f.key}-${name}`}
              className="input"
              type={f.type || 'text'}
              min={f.min}
              max={f.max}
              minLength={f.minLength}
              required={f.required}
              disabled={busy}
              autoComplete={f.type === 'password' ? 'new-password' : undefined}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
            {f.help && <p className="mt-1 text-xs text-slate-400">{f.help}</p>}
          </div>
        ))}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" disabled={busy} onClick={() => start('view')}>Cancel</button>
        </div>
      </form>
    );
  }

  return (
    <div className="card py-3">
      {children}
      {mode === 'confirm' ? (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3" role="alertdialog" aria-label={`Confirm deleting ${name}`}>
          <p className="text-sm text-red-800">Delete {noun} <strong>{name}</strong>? {deleteWarning}</p>
          {error && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{error}</p>}
          <div className="mt-2 flex gap-2">
            <button type="button" className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60" disabled={busy} onClick={remove}>
              {busy ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" disabled={busy} onClick={() => start('view')}>Keep</button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex gap-3 text-sm">
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => start('edit')} aria-label={`Edit ${name}`}>Edit</button>
          <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => start('confirm')} aria-label={`Delete ${name}`}>Delete</button>
        </div>
      )}
    </div>
  );
}

function StaffServices({ staff, allServices, onChange }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const assignedIds = new Set(staff.staffAssignments.map((a) => a.serviceId));
  const available = allServices.filter((s) => !assignedIds.has(s.id));

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onChange();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {staff.staffAssignments.length === 0 && <span className="text-sm text-slate-500">No services assigned</span>}
        {staff.staffAssignments.map((a) => (
          <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs text-slate-700">
            {a.service.name}
            <button
              type="button"
              disabled={busy}
              aria-label={`Remove ${a.service.name} from ${staff.name}`}
              className="rounded-full px-1.5 text-slate-500 hover:bg-slate-200 hover:text-red-600"
              onClick={() => run(() => client.delete(`/admin/staff/${staff.id}/services/${a.serviceId}`))}
            >×</button>
          </span>
        ))}
      </div>
      {available.length > 0 && (
        <select
          className="input mt-2 max-w-xs py-1 text-sm"
          aria-label={`Assign a service to ${staff.name}`}
          disabled={busy}
          value=""
          onChange={(e) => e.target.value && run(() => client.post('/admin/staff/assign', { staffId: staff.id, serviceId: e.target.value }))}
        >
          <option value="">+ Assign a service…</option>
          {available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}

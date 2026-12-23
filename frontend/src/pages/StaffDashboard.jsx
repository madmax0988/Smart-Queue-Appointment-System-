import { useEffect, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { getSocket, onSocketChange } from '../store/socketStore';

export default function StaffDashboard() {
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    client
      .get('/services/mine')
      .then(({ data }) => setServices(data.data))
      .catch((err) => setError(getErrorMessage(err)));
  }, []);

  const refresh = (sid) => {
    if (!sid) return;
    client
      .get(`/queues/service/${sid}`)
      .then(({ data }) => setSnapshot(data.data))
      .catch((err) => setError(getErrorMessage(err)));
  };

  useEffect(() => { refresh(serviceId); }, [serviceId]);

  useEffect(() => {
    if (!serviceId) return;
    const onUpdate = (payload) => setSnapshot(payload);
    let current = null;
    const attach = (socket) => {
      current = socket;
      if (!current) return;
      current.emit('queue:subscribe', serviceId);
      current.on('queue:updated', onUpdate);
    };
    const detach = () => {
      if (!current) return;
      current.emit('queue:unsubscribe', serviceId);
      current.off('queue:updated', onUpdate);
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
  }, [serviceId]);

  const callNext = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await client.patch(`/queues/service/${serviceId}/next`);
      setSnapshot(data.data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const updateEntry = async (entryId, status, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await client.patch(`/queues/service/${serviceId}/entries/${entryId}`, { status });
      setSnapshot(data.data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const serving = snapshot?.nowServingEntry;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">Staff queue control</h1>

      <div className="card mb-6">
        <label className="label" htmlFor="staff-service">Service</label>
        <select id="staff-service" className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          <option value="">Select an assigned service</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {services.length === 0 && <p className="mt-2 text-sm text-slate-500">You aren&apos;t assigned to any service yet. Ask an admin to assign you.</p>}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      {serviceId && snapshot && (
        <>
          <div className="card mb-6" data-testid="now-serving">
            <p className="text-xs uppercase tracking-wide text-slate-400">Now serving</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-3xl font-bold text-brand-700">{snapshot.nowServing || '—'}</p>
                {serving && <p className="text-sm text-slate-600">{serving.customerName}</p>}
                {!serving && <p className="text-sm text-slate-400">Nobody is being served.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {serving && (
                  <>
                    <button className="btn-secondary" disabled={busy} onClick={() => updateEntry(serving.id, 'COMPLETED')}>Complete</button>
                    <button
                      className="btn-danger"
                      disabled={busy}
                      onClick={() => updateEntry(serving.id, 'NO_SHOW', `Mark ${serving.customerName} (${serving.tokenLabel}) as a no-show?`)}
                    >
                      No-show
                    </button>
                  </>
                )}
                <button className="btn-primary" disabled={busy || (!serving && snapshot.waitingCount === 0)} onClick={callNext}>
                  {busy ? 'Working…' : serving ? 'Complete & call next' : 'Call next'}
                </button>
              </div>
            </div>
          </div>

          <h2 className="mb-3 text-lg font-semibold">Waiting ({snapshot.waitingCount})</h2>
          <div className="space-y-2">
            {snapshot.entries.length === 0 && <p className="text-sm text-slate-500">No one waiting right now.</p>}
            {snapshot.entries.map((entry) => (
              <div key={entry.id} className="card flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="mr-2 text-xs text-slate-400">#{entry.position}</span>
                  <span className="font-medium">{entry.tokenLabel}</span>
                  <span className="ml-2 text-sm text-slate-500">{entry.customerName}</span>
                  <span className="ml-2 text-xs text-slate-400">~{entry.estimatedWaitMinutes} min</span>
                </div>
                <div className="flex gap-2">
                  <button className="btn-secondary" disabled={busy} onClick={() => updateEntry(entry.id, 'SKIPPED')}>Skip</button>
                  <button
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => updateEntry(entry.id, 'NO_SHOW', `Mark ${entry.customerName} (${entry.tokenLabel}) as a no-show?`)}
                  >
                    No-show
                  </button>
                  <button
                    className="btn-danger"
                    disabled={busy}
                    onClick={() => updateEntry(entry.id, 'CANCELLED', `Cancel ${entry.customerName}'s appointment (${entry.tokenLabel})? This frees their slot.`)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ))}
          </div>

          {snapshot.skipped?.length > 0 && (
            <div className="mt-8" data-testid="skipped">
              <h2 className="mb-3 text-lg font-semibold text-slate-700">Skipped ({snapshot.skipped.length})</h2>
              <div className="space-y-2">
                {snapshot.skipped.map((entry) => (
                  <div key={entry.id} className="card flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <span className="font-medium">{entry.tokenLabel}</span>
                      <span className="ml-2 text-sm text-slate-500">{entry.customerName}</span>
                    </div>
                    <div className="flex gap-2">
                      <button className="btn-primary" disabled={busy} onClick={() => updateEntry(entry.id, 'WAITING')}>Return to queue</button>
                      <button
                        className="btn-danger"
                        disabled={busy}
                        onClick={() => updateEntry(entry.id, 'NO_SHOW', `Mark ${entry.customerName} (${entry.tokenLabel}) as a no-show?`)}
                      >
                        No-show
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

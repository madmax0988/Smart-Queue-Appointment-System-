// Small dependency-free SVG charts. Every series has a text label and a number
// in the legend / data table, so nothing relies on colour alone.

export const SERIES = [
  { key: 'completed', label: 'Completed', color: '#15803d' },
  { key: 'booked', label: 'Booked', color: '#2563eb' },
  { key: 'noShow', label: 'No-show', color: '#d97706' },
  { key: 'cancelled', label: 'Cancelled', color: '#94a3b8' },
];

function niceMax(value) {
  if (value <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s * 4 >= value) || 10 * pow;
  return Math.ceil(value / step) * step;
}

const shortDate = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function Legend({ totals }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {SERIES.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} />
          <span className="text-slate-600">{s.label}</span>
          <span className="font-semibold text-slate-800">{totals[s.key]}</span>
        </li>
      ))}
    </ul>
  );
}

/** Stacked daily bars. `daily`: [{ date, completed, booked, noShow, cancelled, total }] */
export function DailyChart({ daily }) {
  const W = 720;
  const H = 240;
  const pad = { top: 12, right: 8, bottom: 28, left: 34 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...daily.map((d) => d.total)));
  const slot = innerW / daily.length;
  const barW = Math.max(1, slot * 0.7);
  const y = (v) => pad.top + innerH - (v / max) * innerH;
  const labelEvery = Math.ceil(daily.length / 8);
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const total = daily.reduce((n, d) => n + d.total, 0);

  return (
    <div>
      <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[520px]"
        role="img"
        aria-label={`Appointments per day from ${shortDate(daily[0].date)} to ${shortDate(daily[daily.length - 1].date)}: ${total} in total`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={pad.left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">{Math.round(t)}</text>
          </g>
        ))}
        {daily.map((d, i) => {
          let acc = 0;
          const x = pad.left + i * slot + (slot - barW) / 2;
          return (
            <g key={d.date}>
              <title>{`${shortDate(d.date)}: ${d.total} appointment(s) — ${SERIES.map((s) => `${s.label} ${d[s.key]}`).join(', ')}`}</title>
              {SERIES.map((s) => {
                const v = d[s.key];
                if (!v) return null;
                const top = y(acc + v);
                const h = y(acc) - top;
                acc += v;
                return <rect key={s.key} x={x} y={top} width={barW} height={h} fill={s.color} />;
              })}
              {i % labelEvery === 0 && (
                <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#64748b">{shortDate(d.date)}</text>
              )}
            </g>
          );
        })}
      </svg>
      </div>
      {total === 0 && <p className="mt-1 text-center text-sm text-slate-500">No appointments in this period.</p>}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-slate-500 hover:text-slate-700">View as table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr><th className="px-2 py-1">Date</th>{SERIES.map((s) => <th key={s.key} className="px-2 py-1">{s.label}</th>)}<th className="px-2 py-1">Total</th></tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date} className="border-t border-slate-100">
                  <td className="px-2 py-1">{shortDate(d.date)}</td>
                  {SERIES.map((s) => <td key={s.key} className="px-2 py-1">{d[s.key]}</td>)}
                  <td className="px-2 py-1 font-medium">{d.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** One 100% stacked horizontal bar for the status split. */
export function StatusBar({ totals }) {
  const total = SERIES.reduce((n, s) => n + totals[s.key], 0);
  if (!total) return <p className="text-sm text-slate-500">No appointments in this period.</p>;
  return (
    <div
      className="flex h-6 w-full overflow-hidden rounded-md"
      role="img"
      aria-label={SERIES.map((s) => `${s.label} ${Math.round((totals[s.key] / total) * 100)}%`).join(', ')}
    >
      {SERIES.map((s) => totals[s.key] > 0 && (
        <div key={s.key} title={`${s.label}: ${totals[s.key]}`} style={{ width: `${(totals[s.key] / total) * 100}%`, background: s.color }} />
      ))}
    </div>
  );
}

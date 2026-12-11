import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApiQuery } from '../../hooks/useApi';
import { Card, EmptyState, PageHeader, QueryState, Stat } from '../../components/ui';
import { formatNumber, humanize } from '../../utils/format';

const RANGES = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days']];

/**
 * Voice command analytics from VoiceCommandLog (via GET /admin/ai/usage → voice).
 * The API currently exposes only per-intent aggregates, not individual voice command records.
 */
export default function VoiceLogsPage() {
  const [range, setRange] = useState('30d');
  const q = useApiQuery('ai-usage', '/admin/ai/usage', { range });
  return (
    <div>
      <PageHeader title="Voice commands" description="What shoppers ask the voice assistant, and how often commands are rejected by validation" actions={(
        <select className="input w-auto" aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)}>
          {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )} />
      <QueryState query={q}>
        {({ data }) => {
          const rows = (data.voice || []).map((r) => ({ intent: r._id || 'unknown', total: r.n, invalid: r.failed || 0, valid: r.n - (r.failed || 0) }));
          const total = rows.reduce((s, r) => s + r.total, 0);
          const invalid = rows.reduce((s, r) => s + r.invalid, 0);
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Stat label="Voice commands" value={formatNumber(total)} />
                <Stat label="Valid" value={formatNumber(total - invalid)} sub={total ? `${(((total - invalid) / total) * 100).toFixed(1)}%` : undefined} />
                <Stat label="Rejected / invalid" value={formatNumber(invalid)} />
                <Stat label="Distinct intents" value={formatNumber(rows.length)} />
              </div>
              <Card title="Commands by intent">
                {rows.length ? (
                  <div className="h-72" role="img" aria-label="Voice commands by intent">
                    <ResponsiveContainer>
                      <BarChart data={rows} margin={{ left: 8, right: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="intent" tickFormatter={humanize} tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={50} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip labelFormatter={humanize} />
                        <Bar dataKey="valid" stackId="a" fill="#4f46e5" name="Valid" />
                        <Bar dataKey="invalid" stackId="a" fill="#f59e0b" name="Invalid" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <EmptyState title="No voice commands in this range" description="Commands from the website and mobile voice assistant are logged automatically." />}
              </Card>
              {rows.length > 0 && (
                <Card title="Intent breakdown" bodyClass="p-0">
                  <table className="min-w-full">
                    <thead className="bg-slate-50"><tr><th className="th">Intent</th><th className="th">Commands</th><th className="th">Invalid</th><th className="th">Invalid rate</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.intent} className="border-t border-slate-100">
                          <td className="td">{humanize(r.intent)}</td><td className="td">{formatNumber(r.total)}</td><td className="td">{formatNumber(r.invalid)}</td>
                          <td className="td">{r.total ? `${((r.invalid / r.total) * 100).toFixed(1)}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              )}
              <p className="text-xs text-slate-400">Individual transcripts are not exposed by the admin API yet, so this page shows aggregates only.</p>
            </div>
          );
        }}
      </QueryState>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, KeyRound, PlugZap, XCircle } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { post, put } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Badge, Card, EmptyState, Field, PageHeader, QueryState, Spinner, Stat, Tabs, Toggle } from '../../components/ui';
import { MultiSelect } from '../../components/Pickers';
import { AI_PROVIDERS, RAG_COLLECTIONS } from '../../constants';
import { compact, formatDate, formatNumber, humanize } from '../../utils/format';

export default function AiSettingsPage() {
  const [tab, setTab] = useState('config');
  return (
    <div>
      <PageHeader title="AI assistant" description="Provider, behaviour, retrieval and observability for the shopping assistant and voice commands" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'config', label: 'Configuration' }, { value: 'usage', label: 'Usage' }, { value: 'logs', label: 'Request logs' }, { value: 'unanswered', label: 'Unanswered questions' }, { value: 'feedback', label: 'User feedback' }]} />
      {tab === 'config' && <ConfigTab />}
      {tab === 'usage' && <UsageTab />}
      {tab === 'logs' && <LogsTab />}
      {(tab === 'unanswered' || tab === 'feedback') && <QuestionsTab type={tab} />}
    </div>
  );
}

function ConfigTab() {
  const q = useApiQuery('ai-config', '/admin/ai/config');
  const [v, setV] = useState(null);
  const [test, setTest] = useState(null);
  useEffect(() => {
    const c = q.data?.data;
    if (!c) return;
    setV({
      enabled: c.enabled !== false, voiceEnabled: c.voiceEnabled !== false, provider: c.provider || 'none', model: c.model || '', baseUrl: c.baseUrl || '', apiKey: '', clearApiKey: false,
      fallbackProvider: c.fallbackProvider || 'none', fallbackModel: c.fallbackModel || '', fallbackBaseUrl: c.fallbackBaseUrl || '', fallbackApiKey: '',
      temperature: c.temperature ?? 0.3, maxOutputTokens: c.maxOutputTokens ?? 800, systemPrompt: c.systemPrompt || '', personality: c.personality || '', fallbackResponse: c.fallbackResponse || '',
      ragEnabled: c.rag?.enabled !== false, topK: c.rag?.topK ?? 5, minScore: c.rag?.minScore ?? 0.2, collections: c.rag?.collections || [],
      windowSeconds: c.rateLimit?.windowSeconds ?? 60, maxRequests: c.rateLimit?.maxRequests ?? 20, costIn: c.costPer1kInputTokens ?? 0, costOut: c.costPer1kOutputTokens ?? 0,
    });
  }, [q.data]);
  const save = useApiMutation((b) => put('/admin/ai/config', b), { invalidate: ['ai-config'], success: 'AI settings saved' });
  const runTest = useApiMutation(() => post('/admin/ai/test'), { success: false, onSuccess: (r) => setTest(r.data) });
  if (q.isLoading || !v) return <Spinner />;
  const c = q.data.data;
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'number' ? e.target.value : e.target.value) : e });
  const submit = (e) => {
    e.preventDefault();
    save.mutate(({
      enabled: v.enabled, voiceEnabled: v.voiceEnabled, provider: v.provider, model: v.model, baseUrl: v.baseUrl, apiKey: v.apiKey || undefined, clearApiKey: v.clearApiKey || undefined,
      fallbackProvider: v.fallbackProvider, fallbackModel: v.fallbackModel, fallbackBaseUrl: v.fallbackBaseUrl, fallbackApiKey: v.fallbackApiKey || undefined,
      temperature: Number(v.temperature), maxOutputTokens: Number(v.maxOutputTokens), systemPrompt: v.systemPrompt, personality: v.personality, fallbackResponse: v.fallbackResponse,
      rag: { enabled: v.ragEnabled, topK: Number(v.topK), minScore: Number(v.minScore), collections: v.collections },
      rateLimit: { windowSeconds: Number(v.windowSeconds), maxRequests: Number(v.maxRequests) },
      costPer1kInputTokens: Number(v.costIn), costPer1kOutputTokens: Number(v.costOut),
    }));
    setV({ ...v, apiKey: '', fallbackApiKey: '', clearApiKey: false });
  };
  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Card title="Provider">
          <p className="mb-3 text-sm text-slate-600">Effective engine: <Badge tone={c.effectiveProvider === 'none' ? 'amber' : 'green'}>{c.effectiveProvider === 'none' ? 'Rule-based (no LLM)' : c.effectiveProvider}</Badge> <span className="text-xs text-slate-400">source: {c.providerSource}</span></p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="LLM provider">{(i) => <select id={i} className="input" value={v.provider} onChange={set('provider')}>{AI_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}</select>}</Field>
            <Field label="Model" hint="e.g. llama-3.3-70b-versatile, gemini-2.0-flash, llama3.1">{(i) => <input id={i} className="input" value={v.model} onChange={set('model')} />}</Field>
            <Field label="Base URL" hint="Only for openai-compatible / ollama">{(i) => <input id={i} type="url" className="input" value={v.baseUrl} onChange={set('baseUrl')} />}</Field>
            <Field label="API key" hint="Write-only. Stored encrypted and never shown again.">{(i) => (
              <div>
                <input id={i} type="password" autoComplete="new-password" className="input" placeholder={c.hasApiKey ? '•••••••• (key is set — enter to replace)' : 'Not set'} value={v.apiKey} onChange={set('apiKey')} />
                <p className="mt-1 flex items-center gap-1 text-xs">{c.hasApiKey ? <><KeyRound className="h-3 w-3 text-emerald-600" />Key is set</> : 'No key stored'}{c.hasApiKey && <label className="ml-auto flex items-center gap-1"><input type="checkbox" checked={v.clearApiKey} onChange={(e) => setV({ ...v, clearApiKey: e.target.checked })} />Remove key</label>}</p>
              </div>
            )}</Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-secondary" disabled={runTest.isPending} onClick={() => runTest.mutate()}>{runTest.isPending ? <Spinner /> : <PlugZap className="h-4 w-4" />}Test connection</button>
            {test && (test.ok
              ? <span className="flex items-center gap-1 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" />Connected in {test.latencyMs} ms{test.sample && ` · replied “${test.sample}”`}</span>
              : <span className="flex items-center gap-1 text-sm text-red-600"><XCircle className="h-4 w-4" />{test.error}</span>)}
          </div>
          <p className="mt-2 text-xs text-slate-400">Save before testing a new key. Without a provider the assistant uses the deterministic engine with real catalog & knowledge-base data.</p>
        </Card>
        <Card title="Fallback provider (optional)">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Provider">{(i) => <select id={i} className="input" value={v.fallbackProvider} onChange={set('fallbackProvider')}>{AI_PROVIDERS.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
            <Field label="Model">{(i) => <input id={i} className="input" value={v.fallbackModel} onChange={set('fallbackModel')} />}</Field>
            <Field label="Base URL">{(i) => <input id={i} type="url" className="input" value={v.fallbackBaseUrl} onChange={set('fallbackBaseUrl')} />}</Field>
            <Field label="API key" hint={c.hasFallbackApiKey ? 'Key is set — enter to replace' : 'Not set'}>{(i) => <input id={i} type="password" autoComplete="new-password" className="input" value={v.fallbackApiKey} onChange={set('fallbackApiKey')} />}</Field>
          </div>
        </Card>
        <Card title="Behaviour">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Temperature">{(i) => <input id={i} type="number" step="0.1" min="0" max="2" className="input" value={v.temperature} onChange={set('temperature')} />}</Field>
            <Field label="Max output tokens">{(i) => <input id={i} type="number" min="64" max="8192" className="input" value={v.maxOutputTokens} onChange={set('maxOutputTokens')} />}</Field>
            <Field label="Personality" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.personality} onChange={set('personality')} />}</Field>
            <Field label="Additional system prompt" hint="Appended after the built-in safety rules, which cannot be overridden" className="sm:col-span-2">{(i) => <textarea id={i} rows={5} className="input" value={v.systemPrompt} onChange={set('systemPrompt')} />}</Field>
            <Field label="Fallback response" hint="Shown when the AI fails" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.fallbackResponse} onChange={set('fallbackResponse')} />}</Field>
          </div>
        </Card>
      </div>
      <div className="space-y-5">
        <Card title="Features">
          <div className="space-y-3">
            <Toggle checked={v.enabled} onChange={set('enabled')} label="AI assistant enabled" />
            <Toggle checked={v.voiceEnabled} onChange={set('voiceEnabled')} label="Voice commands enabled" />
          </div>
        </Card>
        <Card title="Retrieval (RAG)">
          <div className="space-y-3">
            <Toggle checked={v.ragEnabled} onChange={set('ragEnabled')} label="Use knowledge base" />
            <Field label="Top-K chunks">{(i) => <input id={i} type="number" min="1" max="20" className="input" value={v.topK} onChange={set('topK')} />}</Field>
            <Field label="Minimum similarity" hint="0–1; chunks below are never used">{(i) => <input id={i} type="number" step="0.05" min="0" max="1" className="input" value={v.minScore} onChange={set('minScore')} />}</Field>
            <MultiSelect label="Collections" value={v.collections} onChange={set('collections')} options={RAG_COLLECTIONS.map((x) => ({ value: x, label: humanize(x) }))} />
          </div>
        </Card>
        <Card title="Rate limits & cost">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Window (s)">{(i) => <input id={i} type="number" min="10" className="input" value={v.windowSeconds} onChange={set('windowSeconds')} />}</Field>
            <Field label="Max messages">{(i) => <input id={i} type="number" min="1" className="input" value={v.maxRequests} onChange={set('maxRequests')} />}</Field>
            <Field label="USD / 1k input">{(i) => <input id={i} type="number" step="0.0001" min="0" className="input" value={v.costIn} onChange={set('costIn')} />}</Field>
            <Field label="USD / 1k output">{(i) => <input id={i} type="number" step="0.0001" min="0" className="input" value={v.costOut} onChange={set('costOut')} />}</Field>
          </div>
        </Card>
        <button type="submit" className="btn-primary w-full" disabled={save.isPending}>{save.isPending && <Spinner />}Save settings</button>
      </div>
    </form>
  );
}

function UsageTab() {
  const [range, setRange] = useState('30d');
  const q = useApiQuery('ai-usage', '/admin/ai/usage', { range });
  return (
    <div>
      <select className="input mb-4 w-auto" aria-label="Range" value={range} onChange={(e) => setRange(e.target.value)}>{[['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days']].map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
      <QueryState query={q}>
        {({ data: d }) => (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat label="Requests" value={formatNumber(d.totals.requests)} sub={`${formatNumber(d.totals.errors)} errors`} />
              <Stat label="Tokens" value={formatNumber((d.totals.inputTokens || 0) + (d.totals.outputTokens || 0))} sub={`${formatNumber(d.totals.inputTokens)} in · ${formatNumber(d.totals.outputTokens)} out`} />
              <Stat label="Avg latency" value={d.totals.avgLatency ? `${Math.round(d.totals.avgLatency)} ms` : '—'} sub={d.totals.avgRetrieval ? `retrieval ${Math.round(d.totals.avgRetrieval)} ms` : undefined} />
              <Stat label="Est. cost" value={`$${(d.totals.cost || 0).toFixed(4)}`} />
            </div>
            <Card title="Requests per day">
              {d.byDay.length ? <div className="h-64"><ResponsiveContainer><BarChart data={d.byDay}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="_id" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="requests" fill="#4f46e5" /></BarChart></ResponsiveContainer></div> : <EmptyState title="No AI requests in this range" />}
            </Card>
            <div className="grid gap-5 lg:grid-cols-3">
              <Card title="By provider / engine">{d.byProvider.map((p, i) => <p key={i} className="flex justify-between text-sm"><span>{p._id.provider || 'none'} · {p._id.engine}</span><span>{p.requests}</span></p>)}</Card>
              <Card title="Top intents">{d.byIntent.map((p) => <p key={p._id || 'none'} className="flex justify-between text-sm"><span>{humanize(p._id || 'unknown')}</span><span>{p.n}</span></p>)}</Card>
              <Card title="Voice commands">{d.voice.length ? d.voice.map((p) => <p key={p._id || 'none'} className="flex justify-between text-sm"><span>{humanize(p._id || 'unknown')}</span><span>{p.n}{p.failed ? ` (${p.failed} invalid)` : ''}</span></p>) : <p className="text-sm text-slate-500">No voice commands yet</p>}</Card>
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}

function LogsTab() {
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [page, setPage] = useState(1);
  const query = useApiQuery('ai-logs', '/admin/ai/logs', compact({ page, success: errorsOnly ? 'false' : undefined }));
  const columns = useMemo(() => [
    { header: 'Time', cell: ({ row }) => <span className="whitespace-nowrap text-xs">{formatDate(row.original.createdAt, true)}</span> },
    { header: 'User', cell: ({ row }) => row.original.user?.email || 'guest' },
    { header: 'Engine', cell: ({ row: { original: l } }) => <span className="text-xs">{l.engine} · {l.provider}{l.model && ` · ${l.model}`}</span> },
    { header: 'Intent', cell: ({ row }) => humanize(row.original.intent || '—') },
    { header: 'Tools', cell: ({ row }) => <span className="text-xs">{(row.original.toolsUsed || []).join(', ') || '—'}</span> },
    { header: 'Tokens', cell: ({ row: { original: l } }) => (l.inputTokens ? `${l.inputTokens}/${l.outputTokens}` : '—') },
    { header: 'Latency', cell: ({ row: { original: l } }) => `${l.latencyMs ?? '—'} ms${l.retrievalMs ? ` (RAG ${l.retrievalMs})` : ''}` },
    { header: 'Docs', cell: ({ row }) => row.original.retrievedDocumentIds?.length || 0 },
    { header: 'Result', cell: ({ row: { original: l } }) => (l.success ? <Badge tone="green">OK</Badge> : <span title={l.error}><Badge tone="red">Error</Badge></span>) },
  ], []);
  return (
    <div className="card">
      <div className="border-b border-slate-100 p-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={errorsOnly} onChange={(e) => { setErrorsOnly(e.target.checked); setPage(1); }} />Errors only</label></div>
      <DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No AI requests logged yet" />
    </div>
  );
}

function QuestionsTab({ type }) {
  const [page, setPage] = useState(1);
  const query = useApiQuery('ai-questions', '/admin/ai/questions', { type, page });
  const columns = useMemo(() => [
    { header: 'When', cell: ({ row }) => <span className="whitespace-nowrap text-xs">{formatDate(row.original.createdAt, true)}</span> },
    { header: 'Customer asked', cell: ({ row }) => <p className="max-w-sm text-sm">{row.original.question || '—'}</p> },
    { header: 'Assistant answered', cell: ({ row }) => <p className="max-w-md text-sm text-slate-600">{row.original.answer}</p> },
    { header: 'Engine', cell: ({ row }) => <span className="text-xs">{row.original.engine}</span> },
    ...(type === 'feedback' ? [{ header: 'Feedback', cell: ({ row: { original: m } }) => <div><Badge tone={m.feedback?.rating === 'up' ? 'green' : 'red'}>{m.feedback?.rating === 'up' ? 'Helpful' : 'Not helpful'}</Badge>{m.feedback?.comment && <p className="mt-1 text-xs">{m.feedback.comment}</p>}</div> }] : []),
  ], [type]);
  return (
    <div className="card">
      <p className="border-b border-slate-100 p-3 text-sm text-slate-500">{type === 'unanswered' ? 'Questions the assistant could not answer from the catalog or knowledge base — add knowledge articles to cover them.' : 'Thumbs up/down left by customers on assistant answers.'}</p>
      <DataTable columns={columns} query={query} onPage={setPage} emptyTitle={type === 'unanswered' ? 'No unanswered questions' : 'No feedback yet'} />
    </div>
  );
}

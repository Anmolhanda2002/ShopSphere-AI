import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, Paperclip, RotateCcw, Send, X, XCircle } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { useDebounce } from '../../hooks/useDebounce';
import { get, patch, post, upload } from '../../services/api';
import { getSocket } from '../../services/socket';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { Badge, EmptyState, ErrorState, PageHeader, Pagination, Spinner, Tabs, TableSkeleton } from '../../components/ui';
import { errorMessage, formatDate, formatINR, hasPermission, humanize } from '../../utils/format';

const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export default function SupportPage() {
  const { id } = useParams();
  const qc = useQueryClient();

  // Any conversation change anywhere refreshes the inbox list (live).
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const onConv = () => qc.invalidateQueries({ queryKey: ['support-inbox'] });
    s.on('support:conversation', onConv);
    return () => s.off('support:conversation', onConv);
  }, [qc]);

  return (
    <div>
      <PageHeader title="Support inbox" description="Live customer conversations. Internal notes are never visible to customers." />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className={id ? 'hidden lg:block' : ''}><Inbox activeId={id} /></div>
        <div className={id ? '' : 'hidden lg:block'}>
          {id ? <ConversationView key={id} id={id} /> : <div className="card"><EmptyState title="Select a conversation" description="Pick a conversation on the left to read and reply." /></div>}
        </div>
      </div>
    </div>
  );
}

function Inbox({ activeId }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState('open');
  const [assigned, setAssigned] = useState('');
  const [priority, setPriority] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(term);
  const params = Object.fromEntries(Object.entries({ status, assigned, priority, q, page, limit: 30 }).filter(([, v]) => v !== '' && v !== undefined));
  const query = useApiQuery('support-inbox', '/admin/support/conversations', params);
  const rows = query.data?.data || [];
  return (
    <div className="card">
      <div className="border-b border-slate-100 p-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: 'open', label: 'Open' }, { value: 'pending', label: 'Pending' }, { value: 'closed', label: 'Closed' }, { value: '', label: 'All' }]} />
        <div className="flex flex-wrap gap-2">
          <input className="input" aria-label="Search conversations" placeholder="Subject, customer name or email…" value={term} onChange={(e) => { setTerm(e.target.value); setPage(1); }} />
          <select className="input w-auto flex-1" aria-label="Assignment" value={assigned} onChange={(e) => { setAssigned(e.target.value); setPage(1); }}>
            <option value="">Anyone</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>
          </select>
          <select className="input w-auto flex-1" aria-label="Priority" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
            <option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{humanize(p)}</option>)}
          </select>
        </div>
      </div>
      {query.isLoading && <TableSkeleton rows={5} cols={1} />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {!query.isLoading && !query.isError && !rows.length && <EmptyState title="No conversations" description="Customer support requests and AI hand-offs appear here." />}
      <ul className="max-h-[65vh] divide-y divide-slate-100 overflow-y-auto">
        {rows.map((c) => (
          <li key={c._id}>
            <button type="button" onClick={() => navigate(`/support/${c._id}`)}
              className={`w-full px-4 py-3 text-left hover:bg-slate-50 ${activeId === c._id ? 'bg-brand-50' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="flex-1 truncate text-sm font-medium text-slate-800">{c.customer?.name || 'Customer'}</span>
                <span className="text-[11px] text-slate-400">{formatDate(c.lastMessageAt, true)}</span>
              </div>
              <p className="truncate text-sm text-slate-700">{c.subject}</p>
              <p className="truncate text-xs text-slate-500">{c.lastMessagePreview || '—'}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <Badge status={c.status} />
                {c.priority !== 'normal' && <Badge status={c.priority} />}
                {c.source === 'ai_handoff' && <Badge tone="violet">AI hand-off</Badge>}
                <span className="text-[11px] text-slate-400">{c.assignedTo?.name ? `→ ${c.assignedTo.name}` : 'Unassigned'}</span>
                {c.unreadByStaff > 0 && <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">{c.unreadByStaff}</span>}
              </div>
            </button>
          </li>
        ))}
      </ul>
      <Pagination pagination={query.data?.pagination} onPage={setPage} />
    </div>
  );
}

function ConversationView({ id }) {
  const user = useAuthStore((s) => s.user);
  const canWrite = hasPermission(user, 'support:write');
  const canCustomers = hasPermission(user, 'customers:read');
  const qc = useQueryClient();
  const key = useMemo(() => ['support-conv', id], [id]);
  const query = useQuery({ queryKey: key, queryFn: () => get(`/admin/support/conversations/${id}`).then((r) => r.data) });
  const agents = useApiQuery('support-agents', '/admin/support/agents', undefined, { enabled: canWrite, staleTime: 300000 });
  const [typing, setTyping] = useState(null);
  const [counterpartOnline, setCounterpartOnline] = useState(null);
  const [older, setOlder] = useState({ loading: false, done: false });
  const bottom = useRef(null);

  const conv = query.data?.conversation;
  const messages = query.data?.messages || [];

  const appendMessage = useCallback((m) => {
    qc.setQueryData(key, (prev) => {
      if (!prev || prev.messages.some((x) => x._id === m._id)) return prev;
      return { ...prev, messages: [...prev.messages, m] };
    });
  }, [qc, key]);

  const markRead = useCallback(() => {
    post(`/admin/support/conversations/${id}/read`).then(() => qc.invalidateQueries({ queryKey: ['support-inbox'] })).catch(() => {});
  }, [id, qc]);

  useEffect(() => { if (conv?.unreadByStaff > 0) markRead(); }, [conv?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Join the conversation room for live messages, typing and presence.
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const join = () => s.emit('support:join', { conversationId: id }, (ack) => { if (ack?.ok) setCounterpartOnline(Boolean(ack.counterpartOnline)); });
    join();
    const onMessage = (m) => {
      if (String(m.conversation) !== String(id)) return;
      appendMessage(m);
      if (m.senderType === 'customer') markRead();
    };
    const onTyping = (e) => { if (String(e.conversationId) === String(id) && !e.isAgent) setTyping(e.typing ? e.name : null); };
    const onStatus = (e) => { if (String(e.conversationId) === String(id)) qc.invalidateQueries({ queryKey: key }); };
    const onPresence = (e) => { if (e.conversationId && String(e.conversationId) === String(id) && !e.isAgent) setCounterpartOnline(Boolean(e.online)); };
    s.on('connect', join);
    s.on('support:message', onMessage);
    s.on('support:typing', onTyping);
    s.on('support:status', onStatus);
    s.on('presence:update', onPresence);
    return () => {
      s.emit('support:leave', { conversationId: id });
      s.off('connect', join); s.off('support:message', onMessage); s.off('support:typing', onTyping); s.off('support:status', onStatus); s.off('presence:update', onPresence);
    };
  }, [id, appendMessage, markRead, qc, key]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  const update = useApiMutation((body) => patch(`/admin/support/conversations/${id}`, body), {
    invalidate: ['support-inbox'],
    onSuccess: (r) => qc.setQueryData(key, (prev) => (prev ? { ...prev, conversation: r.data } : prev)),
  });

  const loadOlder = async () => {
    if (!messages.length) return;
    setOlder({ loading: true, done: false });
    try {
      const r = await get(`/admin/support/conversations/${id}`, { before: messages[0].createdAt, limit: 50 });
      const prevMsgs = r.data.messages;
      qc.setQueryData(key, (prev) => ({ ...prev, messages: [...prevMsgs.filter((m) => !prev.messages.some((x) => x._id === m._id)), ...prev.messages] }));
      setOlder({ loading: false, done: prevMsgs.length < 50 });
    } catch (e) { toast.error(errorMessage(e)); setOlder({ loading: false, done: false }); }
  };

  if (query.isLoading) return <div className="card"><TableSkeleton rows={6} cols={1} /></div>;
  if (query.isError) return <div className="card"><ErrorState error={query.error} onRetry={query.refetch} /></div>;

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_280px]">
      <div className="card flex h-[75vh] flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Link to="/support" className="btn-ghost p-1 lg:hidden" aria-label="Back to inbox"><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-slate-900">{conv.subject}</p>
            <p className="truncate text-xs text-slate-500">
              {conv.customer?.name} · {conv.customer?.email}
              {counterpartOnline !== null && <span className={counterpartOnline ? 'text-emerald-600' : 'text-slate-400'}> · {counterpartOnline ? 'online' : 'offline'}</span>}
            </p>
          </div>
          <Badge status={conv.status} />
          {canWrite && (
            <>
              <label className="sr-only" htmlFor="conv-priority">Priority</label>
              <select id="conv-priority" className="input w-auto py-1 text-xs" value={conv.priority} disabled={update.isPending} onChange={(e) => update.mutate({ priority: e.target.value })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{humanize(p)} priority</option>)}
              </select>
              <label className="sr-only" htmlFor="conv-assignee">Assigned agent</label>
              <select id="conv-assignee" className="input w-auto py-1 text-xs" value={conv.assignedTo?._id || ''} disabled={update.isPending} onChange={(e) => update.mutate({ assignedTo: e.target.value || null })}>
                <option value="">Unassigned</option>
                {(agents.data?.data || []).map((a) => <option key={a._id} value={a._id}>{a._id === user?._id ? `${a.name} (me)` : a.name}</option>)}
              </select>
              {conv.status === 'closed'
                ? <button type="button" className="btn-secondary py-1 text-xs" disabled={update.isPending} onClick={() => update.mutate({ status: 'open' })}><RotateCcw className="h-3.5 w-3.5" />Reopen</button>
                : <button type="button" className="btn-secondary py-1 text-xs" disabled={update.isPending} onClick={() => update.mutate({ status: 'closed' })}><XCircle className="h-3.5 w-3.5" />Close</button>}
            </>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 px-4 py-4" aria-live="polite">
          {messages.length >= 50 && !older.done && (
            <div className="text-center"><button type="button" className="btn-ghost text-xs" disabled={older.loading} onClick={loadOlder}>{older.loading && <Spinner />}Load earlier messages</button></div>
          )}
          {messages.map((m) => <MessageBubble key={m._id} m={m} />)}
          {!messages.length && <p className="text-center text-sm text-slate-500">No messages yet.</p>}
          {typing && <p className="text-xs italic text-slate-500">{typing} is typing…</p>}
          <div ref={bottom} />
        </div>

        {canWrite ? <Composer id={id} onSent={appendMessage} closed={conv.status === 'closed'} /> : <p className="border-t border-slate-100 p-3 text-xs text-slate-500">You have read-only access to support.</p>}
      </div>

      <aside className="space-y-4">
        <div className="card p-4 text-sm">
          <h2 className="mb-2 text-sm font-semibold">Conversation</h2>
          <dl className="space-y-1 text-slate-600">
            <div className="flex justify-between"><dt>Source</dt><dd>{humanize(conv.source)}</dd></div>
            <div className="flex justify-between"><dt>Started</dt><dd>{formatDate(conv.createdAt, true)}</dd></div>
            {conv.closedAt && <div className="flex justify-between"><dt>Closed</dt><dd>{formatDate(conv.closedAt, true)}</dd></div>}
            <div className="flex justify-between"><dt>Assigned</dt><dd>{conv.assignedTo?.name || '—'}</dd></div>
          </dl>
          {conv.order && hasPermission(user, 'orders:read') && <Link to={`/orders/${conv.order}`} className="mt-2 inline-block text-brand-600 hover:underline">View related order</Link>}
        </div>
        {canCustomers && conv.customer?._id && <CustomerContext customerId={conv.customer._id} currentId={id} />}
      </aside>
    </div>
  );
}

function MessageBubble({ m }) {
  if (m.senderType === 'system') {
    return <p className="text-center text-xs text-slate-400">{m.body} · {formatDate(m.createdAt, true)}</p>;
  }
  const mine = m.senderType === 'agent';
  const tone = m.isInternal ? 'border border-amber-200 bg-amber-50 text-amber-900' : mine ? 'bg-brand-600 text-white' : 'bg-white text-slate-800 ring-1 ring-slate-200';
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${tone}`}>
        <p className={`mb-0.5 text-[11px] ${m.isInternal ? 'text-amber-700' : mine ? 'text-indigo-100' : 'text-slate-500'}`}>
          {m.isInternal && <Lock className="mr-1 inline h-3 w-3" aria-hidden="true" />}
          {m.isInternal ? 'Internal note · ' : ''}{m.senderName || humanize(m.senderType)} · {formatDate(m.createdAt, true)}
        </p>
        {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
        {m.attachments?.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {m.attachments.map((a) => (
              <li key={a.url}>
                <a href={a.url} target="_blank" rel="noreferrer noopener" className={`inline-flex items-center gap-1 text-xs underline ${mine && !m.isInternal ? 'text-white' : 'text-brand-700'}`}>
                  <Paperclip className="h-3 w-3" aria-hidden="true" />{a.name || 'attachment'}
                </a>
              </li>
            ))}
          </ul>
        )}
        {mine && !m.isInternal && m.readAt && <p className="mt-0.5 text-right text-[10px] text-indigo-100">Read</p>}
      </div>
    </div>
  );
}

function Composer({ id, onSent, closed }) {
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef(null);
  const typingTimer = useRef(null);
  const typingSent = useRef(false);

  const emitTyping = (v) => {
    const s = getSocket();
    if (!s || internal) return;
    if (!typingSent.current) { s.emit('support:typing', { conversationId: id, typing: true }); typingSent.current = true; }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => { s.emit('support:typing', { conversationId: id, typing: false }); typingSent.current = false; }, v ? 2000 : 0);
  };
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const onFiles = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const r = await upload('/uploads/support-attachments', 'files', [...files].slice(0, 3 - attachments.length));
      setAttachments((a) => [...a, ...r.data].slice(0, 3));
    } catch (e) { toast.error(errorMessage(e)); } finally { setUploading(false); if (file.current) file.current.value = ''; }
  };

  const send = async (e) => {
    e.preventDefault();
    if (!body.trim() && !attachments.length) return;
    setBusy(true);
    try {
      const clientMessageId = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).slice(0, 64);
      const r = await post(`/admin/support/conversations/${id}/messages`, { body: body.trim(), attachments: attachments.length ? attachments : undefined, isInternal: internal || undefined, clientMessageId });
      onSent(r.data);
      setBody(''); setAttachments([]);
      emitTyping(false);
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={send} className={`border-t p-3 ${internal ? 'border-amber-200 bg-amber-50/50' : 'border-slate-100'}`}>
      {closed && !internal && <p className="mb-2 text-xs text-amber-700">This conversation is closed. Replying keeps it closed until you reopen it.</p>}
      {attachments.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {attachments.map((a, i) => (
            <li key={a.url} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs">
              <Paperclip className="h-3 w-3" aria-hidden="true" />{a.name}
              <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setAttachments(attachments.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor="support-reply" className="sr-only">{internal ? 'Internal note' : 'Reply'}</label>
      <textarea id="support-reply" rows={3} className="input" placeholder={internal ? 'Internal note (staff only)…' : 'Write a reply…'} value={body}
        onChange={(e) => { setBody(e.target.value); emitTyping(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e); }} maxLength={5000} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /><Lock className="h-3.5 w-3.5" aria-hidden="true" />Internal note</label>
        <button type="button" className="btn-ghost text-xs" disabled={uploading || attachments.length >= 3} onClick={() => file.current?.click()}>{uploading ? <Spinner /> : <Paperclip className="h-4 w-4" />}Attach</button>
        <input ref={file} type="file" multiple className="hidden" aria-label="Attach files" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" onChange={(e) => onFiles(e.target.files)} />
        <span className="text-[11px] text-slate-400">Ctrl+Enter to send</span>
        <button type="submit" className="btn-primary ml-auto" disabled={busy || (!body.trim() && !attachments.length)}>{busy ? <Spinner /> : <Send className="h-4 w-4" />}{internal ? 'Add note' : 'Send'}</button>
      </div>
    </form>
  );
}

function CustomerContext({ customerId, currentId }) {
  const q = useApiQuery('customer', `/admin/customers/${customerId}`, undefined, { staleTime: 60000 });
  const c = q.data?.data;
  if (q.isLoading) return <div className="card p-4"><Spinner /></div>;
  if (!c) return null;
  return (
    <div className="card p-4 text-sm">
      <h2 className="mb-2 text-sm font-semibold">Customer</h2>
      <Link to={`/customers/${c._id}`} className="font-medium text-brand-600 hover:underline">{c.name}</Link>
      <p className="text-xs text-slate-500">{c.orderCount} orders · {formatINR(c.lifetimePaid)} paid · <Badge status={c.status} /></p>
      <h3 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Tickets</h3>
      {c.tickets?.length ? (
        <ul className="space-y-1">{c.tickets.map((t) => <li key={t._id} className="text-xs"><span className="font-mono">{t.ticketNumber}</span> · {t.subject} <Badge status={t.status} /></li>)}</ul>
      ) : <p className="text-xs text-slate-500">No tickets</p>}
      <h3 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Other conversations</h3>
      {c.conversations?.filter((x) => x._id !== currentId).length ? (
        <ul className="space-y-1">{c.conversations.filter((x) => x._id !== currentId).map((x) => <li key={x._id} className="text-xs"><Link to={`/support/${x._id}`} className="text-brand-600 hover:underline">{x.subject}</Link> <Badge status={x.status} /></li>)}</ul>
      ) : <p className="text-xs text-slate-500">None</p>}
      <h3 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent orders</h3>
      {c.orders?.length ? (
        <ul className="space-y-1">{c.orders.slice(0, 5).map((o) => <li key={o._id} className="flex justify-between text-xs"><Link to={`/orders/${o._id}`} className="font-mono text-brand-600 hover:underline">{o.orderNumber}</Link><Badge status={o.status} /></li>)}</ul>
      ) : <p className="text-xs text-slate-500">No orders</p>}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, Plus, Send } from 'lucide-react';
import { supportApi } from '../../services/api';
import { useSettings } from '../../hooks/useCatalog';
import { toast } from '../../store/uiStore';
import { errorMessage, formatDateTime, timeAgo } from '../../utils/format';
import { Badge, EmptyState, ErrorState, Spinner } from '../../components/common/ui';

function NewConversation({ defaultSubject, onCreated, onCancel }) {
  const [subject, setSubject] = useState(defaultSubject || '');
  const [message, setMessage] = useState('');
  const m = useMutation({
    mutationFn: () => supportApi.start({ subject: subject.trim(), message: message.trim() }),
    onSuccess: (c) => { toast.success('Support request sent'); onCreated(c); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div><label htmlFor="s-sub" className="label">Subject</label><input id="s-sub" className="input" minLength={3} maxLength={120} required value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
      <div><label htmlFor="s-msg" className="label">How can we help?</label><textarea id="s-msg" className="input min-h-[120px]" required maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={m.isPending}>{m.isPending ? 'Sending…' : 'Send'}</button>{onCancel && <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}

function Thread({ id }) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const endRef = useRef(null);
  // No websocket here: poll for agent replies while the thread is open.
  const { data, isLoading, error } = useQuery({ queryKey: ['support', 'messages', id], queryFn: () => supportApi.messages(id), refetchInterval: 8000 });
  useEffect(() => { supportApi.markRead(id).catch(() => {}); }, [id, data?.messages?.length]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [data?.messages?.length]);
  const send = useMutation({
    mutationFn: () => supportApi.send(id, body.trim()),
    onSuccess: () => { setBody(''); qc.invalidateQueries({ queryKey: ['support'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (isLoading) return <div className="p-6"><Spinner /></div>;
  if (error) return <ErrorState message={errorMessage(error)} />;
  const conv = data.conversation;
  return (
    <div className="flex h-[560px] flex-col">
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <div><p className="font-semibold text-slate-900">{conv.subject}</p><p className="text-xs text-slate-500">{conv.assignedTo?.name ? `Handled by ${conv.assignedTo.name}` : 'Waiting for an agent'}</p></div>
        <Badge tone={conv.status === 'closed' ? 'slate' : conv.status === 'pending' ? 'amber' : 'green'}>{conv.status}</Badge>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {data.messages.map((m) => {
          const mine = m.senderType === 'customer';
          return (
            <div key={m._id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${mine ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-800'}`}>
                {!mine && <p className="text-xs font-semibold opacity-80">{m.senderName || (m.senderType === 'system' ? 'ShopSphere' : 'Support')}</p>}
                <p className="whitespace-pre-wrap">{m.body}</p>
                {m.attachments?.map((a) => <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="block text-xs underline">{a.name}</a>)}
                <p className={`mt-1 text-[10px] ${mine ? 'text-brand-100' : 'text-slate-400'}`}>{formatDateTime(m.createdAt)}</p>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      {conv.status !== 'closed' ? (
        <form className="flex gap-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.mutate(); }}>
          <label htmlFor="sup-reply" className="sr-only">Reply</label>
          <input id="sup-reply" className="input" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Type your message" />
          <button type="submit" className="btn-primary" disabled={!body.trim() || send.isPending} aria-label="Send"><Send className="h-4 w-4" /></button>
        </form>
      ) : <p className="border-t border-slate-100 p-3 text-center text-sm text-slate-500">This conversation is closed. Start a new one if you need more help.</p>}
    </div>
  );
}

export default function SupportPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { data: settings } = useSettings();
  const active = params.get('c');
  const [creating, setCreating] = useState(Boolean(location.state?.orderNumber));
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['support', 'list'], queryFn: supportApi.list });
  useEffect(() => { document.title = 'Help & support — ShopSphere'; }, []);
  const select = (id) => { setCreating(false); setParams(id ? { c: id } : {}); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Help & support</h2>
        <button type="button" className="btn-primary" onClick={() => { setCreating(true); setParams({}); }}><Plus className="h-4 w-4" aria-hidden="true" /> New request</button>
      </div>
      {settings?.contact && <p className="text-sm text-slate-600">You can also call {settings.contact.phone} ({settings.contact.hours}) or email {settings.contact.email}.</p>}
      {error && <ErrorState message={errorMessage(error)} onRetry={refetch} />}
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <ul className="space-y-1">
          {isLoading && <Spinner />}
          {(data || []).map((c) => (
            <li key={c._id}>
              <button type="button" onClick={() => select(c._id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${active === c._id ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                <span className="block truncate font-medium text-slate-900">{c.subject}</span>
                <span className="block truncate text-xs text-slate-500">{c.lastMessagePreview}</span>
                <span className="text-xs text-slate-400">{c.status} · {timeAgo(c.lastMessageAt)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="card min-h-[300px]">
          {creating ? (
            <div className="p-5"><NewConversation defaultSubject={location.state?.orderNumber ? `Help with order ${location.state.orderNumber}` : ''} onCancel={data?.length ? () => setCreating(false) : undefined} onCreated={(c) => { qc.invalidateQueries({ queryKey: ['support', 'list'] }); select(c._id); }} /></div>
          ) : active ? <Thread id={active} /> : (
            <div className="p-5"><EmptyState icon={LifeBuoy} title={data?.length ? 'Select a conversation' : 'No support requests yet'} description="Our team usually replies within a few hours." action={<button type="button" className="btn-primary" onClick={() => setCreating(true)}>Contact support</button>} /></div>
          )}
        </div>
      </div>
    </div>
  );
}

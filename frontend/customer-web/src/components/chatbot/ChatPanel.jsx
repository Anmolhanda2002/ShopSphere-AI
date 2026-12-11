import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, Copy, History, LifeBuoy, Plus, RotateCcw, Send, Sparkles, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { aiApi } from '../../services/api';
import { useShoppingContext } from '../../store/shoppingContextStore';
import { useAuthStore } from '../../store/authStore';
import { errorMessage, formatPrice, imageUrl, timeAgo } from '../../utils/format';
import { filtersToApiQuery, isSafeInternalRoute } from '../../utils/filters';
import { readJSON, writeJSON } from '../../utils/storage';
import Markdown from '../common/Markdown';
import { RatingPill, Spinner } from '../common/ui';

const CONV_KEY = 'ss_ai_conversation';
const SUGGESTED = ['Show me men\'s running shoes under ₹2,000', 'Wireless headphones with noise cancellation', 'What is your return policy?', 'Where is my order?'];

function ChatProductCard({ p, onOpen }) {
  return (
    <Link to={`/products/${p.slug}`} onClick={onOpen} className="flex w-40 shrink-0 flex-col rounded-xl border border-slate-200 bg-white p-2 text-left hover:border-brand-300">
      <img src={imageUrl(p.image)} alt="" className="aspect-square w-full rounded-lg bg-slate-100 object-cover" loading="lazy" />
      <span className="mt-1.5 line-clamp-2 text-xs font-medium text-slate-800">{p.name}</span>
      <span className="text-[11px] text-slate-500">{p.brand}</span>
      <span className="mt-0.5 text-sm font-semibold text-slate-900">{formatPrice(p.price)} {p.discountPercent > 0 && <span className="text-[11px] font-medium text-accent-600">{p.discountPercent}% off</span>}</span>
      <RatingPill rating={p.rating} count={p.reviewCount} />
      {!p.inStock && <span className="text-[11px] text-red-600">Out of stock</span>}
    </Link>
  );
}

function ComparisonCard({ comparison }) {
  const products = comparison.products || [];
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[320px] text-xs">
        <thead>
          <tr className="bg-slate-50">
            <th scope="col" className="p-2 text-left font-medium text-slate-500">Spec</th>
            {products.map((p) => <th key={p.id} scope="col" className="p-2 text-left font-semibold text-slate-800"><Link to={`/products/${p.slug}`} className="line-clamp-2 hover:text-brand-700">{p.name}</Link></th>)}
          </tr>
        </thead>
        <tbody>
          {(comparison.rows || []).map((r) => (
            <tr key={r.label} className="border-t border-slate-100">
              <th scope="row" className="p-2 text-left font-medium text-slate-500">{r.label}</th>
              {r.values.map((v, i) => <td key={i} className="p-2 text-slate-700">{r.type === 'money' ? (v ? formatPrice(v) : '—') : String(v ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One assistant/user turn. Assistant turns render products, comparisons, sources and actions. */
function Message({ m, onQuickReply, onNavigate, onFeedback, onRetry, isLast, busy }) {
  const [copied, setCopied] = useState(false);
  const [rated, setRated] = useState(m.feedback?.rating || null);
  if (m.role === 'user') {
    return <div className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2 text-sm text-white">{m.content}</p></div>;
  }
  const actions = m.actions || [];
  const confirm = actions.find((a) => a.type === 'CONFIRM');
  const results = actions.find((a) => ['VIEW_RESULTS', 'APPLY_FILTERS', 'REMOVE_FILTERS', 'CLEAR_FILTERS', 'SORT_PRODUCTS'].includes(a.type) && a.navigation?.route);
  const nav = actions.find((a) => a.type === 'NAVIGATE' && a.navigation?.route);
  const auth = actions.find((a) => a.type === 'REQUIRE_AUTH');
  const copy = async () => { try { await navigator.clipboard.writeText(m.content || ''); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true"><Sparkles className="h-4 w-4" /></span>
        <div className={`min-w-0 max-w-[88%] rounded-2xl rounded-tl-md px-3.5 py-2.5 ${m.error ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-800'}`}>
          {m.content ? <Markdown source={m.content} compact /> : <p className="text-sm italic text-slate-500">No answer.</p>}
        </div>
      </div>
      {m.products?.length > 0 && (
        <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 pl-9">
          {m.products.map((p) => <ChatProductCard key={p.id} p={p} />)}
        </div>
      )}
      {m.comparison && <div className="pl-9"><ComparisonCard comparison={m.comparison} /></div>}
      {m.sources?.length > 0 && (
        <div className="pl-9 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1 font-medium"><BookOpen className="h-3 w-3" aria-hidden="true" /> Sources:</span>{' '}
          {[...new Map(m.sources.map((s) => [s.title, s])).values()].slice(0, 4).map((s) => s.title).join(' · ')}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 pl-9">
        {confirm && isLast && (
          <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <p className="font-medium">{confirm.prompt || 'Please confirm this action.'}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={busy} onClick={() => onQuickReply('Yes')}>Yes, confirm</button>
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => onQuickReply('No')}>No</button>
            </div>
          </div>
        )}
        {results && <button type="button" className="chip chip-active" onClick={() => onNavigate(results.navigation.route)}>View {typeof results.resultCount === 'number' ? `${results.resultCount} ` : ''}results</button>}
        {nav && <button type="button" className="chip chip-active" onClick={() => onNavigate(nav.navigation.route)}>Open {nav.navigation.target?.replace(/-/g, ' ') || 'page'}</button>}
        {auth && <button type="button" className="chip chip-active" onClick={() => onNavigate('/login')}>Sign in</button>}
        {isLast && !confirm && (m.quickReplies || []).map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => onQuickReply(q)}>{q}</button>)}
      </div>
      {!m.error && m._id && (
        <div className="flex items-center gap-1 pl-9 text-slate-400">
          <button type="button" onClick={copy} className="rounded p-1 hover:bg-slate-100 hover:text-slate-600" aria-label="Copy response">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</button>
          <button type="button" onClick={() => { setRated('up'); onFeedback(m._id, 'up'); }} aria-pressed={rated === 'up'} className={`rounded p-1 hover:bg-slate-100 ${rated === 'up' ? 'text-emerald-600' : 'hover:text-slate-600'}`} aria-label="Helpful response"><ThumbsUp className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => { setRated('down'); onFeedback(m._id, 'down'); }} aria-pressed={rated === 'down'} className={`rounded p-1 hover:bg-slate-100 ${rated === 'down' ? 'text-red-600' : 'hover:text-slate-600'}`} aria-label="Unhelpful response"><ThumbsDown className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {m.error && isLast && <div className="pl-9"><button type="button" onClick={onRetry} className="chip"><RotateCcw className="h-3 w-3" aria-hidden="true" /> Retry</button></div>}
    </div>
  );
}

/**
 * AI shopping assistant: POST /ai/chat with the conversation id and the live UI context
 * (route, URL filters, focused/visible products) so references like "the second one" resolve.
 */
export default function ChatPanel({ onClose, fullPage = false }) {
  const [conversationId, setConversationId] = useState(() => readJSON(CONV_KEY, null));
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const listRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const authStatus = useAuthStore((s) => s.status);
  const { focusedProductId, visibleProductIds, compareIds } = useShoppingContext();

  const history = useQuery({ queryKey: ['ai', 'conversations', authStatus], queryFn: aiApi.conversations, enabled: showHistory });

  // Restore the persisted conversation once.
  useEffect(() => {
    if (!conversationId || messages.length) return;
    setLoadingConv(true);
    aiApi.conversation(conversationId)
      .then((d) => setMessages((d.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant')))
      .catch(() => { setConversationId(null); writeJSON(CONV_KEY, null); })
      .finally(() => setLoadingConv(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [messages]);

  const send = useMutation({
    mutationFn: (text) => {
      const params = new URLSearchParams(location.search);
      const context = {
        route: (location.pathname + location.search).slice(0, 300),
        filters: location.pathname === '/products' ? filtersToApiQuery(params, { includePage: false }) : undefined,
        focusedProductId: focusedProductId || undefined,
        visibleProductIds: visibleProductIds.length ? visibleProductIds : undefined,
        compareIds: compareIds.length ? compareIds : undefined,
      };
      return aiApi.chat({ message: text, conversationId: conversationId || undefined, context });
    },
    onSuccess: (r) => {
      const id = String(r.conversationId);
      setConversationId(id);
      writeJSON(CONV_KEY, id);
      setMessages((ms) => [...ms, r.message]);
      const types = (r.message.actions || []).map((a) => a.type);
      if (types.includes('CART_UPDATED')) qc.invalidateQueries({ queryKey: ['cart'] });
      if (types.includes('WISHLIST_UPDATED')) qc.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (e) => setMessages((ms) => [...ms, { role: 'assistant', content: errorMessage(e, 'The assistant is unavailable right now.'), error: true }]),
  });

  const submit = (text) => {
    const t = String(text ?? input).trim();
    if (!t || send.isPending) return;
    setMessages((ms) => [...ms.filter((m) => !m.error), { role: 'user', content: t, _local: Date.now() }]);
    setInput('');
    send.mutate(t);
  };

  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setMessages((ms) => ms.filter((m) => !m.error));
    send.mutate(lastUser.content);
  };

  const openRoute = (route) => {
    if (!isSafeInternalRoute(route)) return;
    navigate(route);
    if (!fullPage && window.matchMedia('(max-width: 640px)').matches) onClose?.();
  };

  const newConversation = () => { setConversationId(null); writeJSON(CONV_KEY, null); setMessages([]); setShowHistory(false); };
  const clearConversation = async () => {
    if (conversationId) { try { await aiApi.deleteConversation(conversationId); } catch { /* already gone */ } }
    newConversation();
    qc.invalidateQueries({ queryKey: ['ai', 'conversations'] });
  };
  const loadConversation = async (id) => {
    setShowHistory(false);
    setLoadingConv(true);
    try {
      const d = await aiApi.conversation(id);
      setConversationId(id);
      writeJSON(CONV_KEY, id);
      setMessages((d.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant'));
    } catch (e) {
      setMessages([{ role: 'assistant', content: errorMessage(e), error: true }]);
    } finally { setLoadingConv(false); }
  };
  const feedback = (messageId, rating) => { aiApi.feedback({ messageId, rating }).catch(() => {}); };

  return (
    <div className={`flex h-full flex-col bg-white ${fullPage ? 'rounded-2xl border border-slate-200' : ''}`}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white" aria-hidden="true"><Sparkles className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-900">ShopSphere Assistant</h2>
          <p className="text-[11px] text-slate-500">Answers from our live catalog & help articles</p>
        </div>
        <button type="button" onClick={() => setShowHistory((s) => !s)} aria-pressed={showHistory} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Chat history" title="Chat history"><History className="h-4 w-4" /></button>
        <button type="button" onClick={newConversation} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="New conversation" title="New conversation"><Plus className="h-4 w-4" /></button>
        <button type="button" onClick={clearConversation} disabled={!conversationId} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40" aria-label="Clear conversation" title="Clear conversation"><Trash2 className="h-4 w-4" /></button>
        {onClose && <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close assistant">✕</button>}
      </div>

      {showHistory ? (
        <div className="flex-1 overflow-y-auto p-3">
          <h3 className="px-1 pb-2 text-xs font-semibold uppercase text-slate-500">Recent conversations</h3>
          {history.isLoading && <div className="p-4"><Spinner /></div>}
          {history.error && <p className="p-2 text-sm text-red-600">{errorMessage(history.error)}</p>}
          {history.data?.length === 0 && <p className="p-2 text-sm text-slate-500">No previous conversations.</p>}
          <ul className="space-y-1">
            {(history.data || []).map((c) => (
              <li key={c._id}>
                <button type="button" onClick={() => loadConversation(c._id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 ${c._id === conversationId ? 'bg-brand-50' : ''}`}>
                  <span className="block truncate font-medium text-slate-800">{c.title || 'Conversation'}</span>
                  <span className="text-xs text-slate-500">{c.messageCount} messages · {timeAgo(c.lastMessageAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite" aria-busy={send.isPending}>
          {loadingConv && <div className="flex justify-center"><Spinner /></div>}
          {!loadingConv && messages.length === 0 && (
            <div className="space-y-3 pt-4 text-center">
              <p className="text-sm text-slate-600">Hi! I can find products, compare them, apply filters, check your orders and answer policy questions.</p>
              <div className="flex flex-col items-stretch gap-2">
                {SUGGESTED.map((s) => <button key={s} type="button" className="rounded-xl border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50" onClick={() => submit(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <Message key={m._id || m._local || i} m={m} isLast={i === messages.length - 1} busy={send.isPending}
              onQuickReply={submit} onNavigate={openRoute} onFeedback={feedback} onRetry={retry} />
          ))}
          {send.isPending && (
            <div className="flex items-center gap-2 pl-1 text-slate-400" role="status" aria-label="Assistant is typing">
              <span className="flex gap-1"><span className="h-2 w-2 animate-bounce rounded-full bg-slate-300" /><span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:120ms]" /><span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:240ms]" /></span>
            </div>
          )}
        </div>
      )}

      <div className="border-t border-slate-100 p-3">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">Message the assistant</label>
          <textarea id="chat-input" rows={1} value={input} maxLength={2000} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
            placeholder="Ask about products, orders, returns…" className="input max-h-32 min-h-[42px] resize-none" />
          <button type="submit" className="btn-primary h-[42px] px-3" disabled={!input.trim() || send.isPending} aria-label="Send message"><Send className="h-4 w-4" /></button>
        </form>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>AI answers can be imperfect. Orders & payments always need your confirmation.</span>
          <button type="button" onClick={() => submit('I want to talk to a human support agent')} className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-brand-600"><LifeBuoy className="h-3 w-3" aria-hidden="true" /> Human help</button>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Keyboard, Mic, MicOff, Square, Volume2, VolumeX, X } from 'lucide-react';
import { voiceApi } from '../../services/api';
import { useUiStore } from '../../store/uiStore';
import { useShoppingContext } from '../../store/shoppingContextStore';
import { speak, stopSpeaking, useAudioRecorder, useSpeechRecognition } from '../../hooks/useSpeech';
import { errorMessage, formatPrice, imageUrl } from '../../utils/format';
import { filtersToApiQuery, isSafeInternalRoute } from '../../utils/filters';
import { readJSON, writeJSON } from '../../utils/storage';
import { ConfirmDialog, Spinner } from '../common/ui';

const EXAMPLES = ['Show men\'s black shirts under 1000', 'Only size medium', 'Sort by lowest price', 'Remove the color filter', 'Add this to my cart', 'Open my orders'];
const sessionId = `web-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`.slice(0, 60);

const ERRORS = {
  'not-allowed': 'Microphone permission was denied. Allow microphone access in your browser, or type your command below.',
  'service-not-allowed': 'Speech recognition is blocked in this browser. Type your command below.',
  'no-speech': "I didn't hear anything. Tap the mic and try again.",
  'audio-capture': 'No microphone was found. Type your command below.',
  network: 'Speech recognition needs a network connection. Type your command below.',
  unsupported: 'Voice input is not supported in this browser. Type your command below.',
};

/**
 * Voice shopping assistant.
 *   mic (Web Speech API, or recorded audio -> POST /voice/transcribe when the server supports it)
 *   -> POST /voice/interpret with { transcript, context: { route, filters (from the URL), focusedProductId, visibleProductIds, compareIds } }
 *   -> execute the validated action for real: navigate to the allowlisted route (filters land in the
 *      URL so the listing, filter controls and result count update), POST /voice/execute for
 *      cart/wishlist actions, confirm dialog for sensitive actions
 *   -> spoken + written confirmation (speechSynthesis).
 */
export default function VoiceAssistant() {
  const open = useUiStore((s) => s.voiceOpen);
  const setOpen = useUiStore((s) => s.setVoiceOpen);
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const ctxStore = useShoppingContext;
  const [phase, setPhase] = useState('idle'); // idle | listening | recording | transcribing | processing | done | error
  const [transcript, setTranscript] = useState('');
  const [reply, setReply] = useState(null); // { message, ok, products, comparison, options, navigation, requiresAuth }
  const [typed, setTyped] = useState('');
  const [showText, setShowText] = useState(false);
  const [pending, setPending] = useState(null); // interpreted action awaiting confirmation
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => readJSON('ss_voice_tts', true));
  const locRef = useRef(location);
  locRef.current = location;

  const { data: caps } = useQuery({ queryKey: ['voice', 'capabilities'], queryFn: voiceApi.capabilities, enabled: open, staleTime: 10 * 60_000 });

  const say = useCallback((message, ok = true, extra = {}) => {
    setReply({ message, ok, ...extra });
    setPhase(ok ? 'done' : 'error');
    speak(message, { enabled: voiceOn });
  }, [voiceOn]);

  const go = useCallback((route) => {
    if (!isSafeInternalRoute(route)) return false;
    navigate(route);
    return true;
  }, [navigate]);

  const invalidateFor = (action) => {
    if (['ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'CHECKOUT'].includes(action)) qc.invalidateQueries({ queryKey: ['cart'] });
    if (action === 'ADD_TO_WISHLIST') qc.invalidateQueries({ queryKey: ['wishlist'] });
  };

  /** Calls /voice/execute (re-validated server-side) and reports the real outcome. */
  const runExecute = useCallback(async (action, payload, confirmed = false) => {
    setPhase('processing');
    try {
      const r = await voiceApi.execute({ action, payload: { productId: payload?.productId || undefined, quantity: payload?.quantity || undefined, variant: payload?.variant && Object.keys(payload.variant).length ? payload.variant : undefined }, confirmed });
      const d = r.data || {};
      invalidateFor(action);
      if (d.navigation?.route) go(d.navigation.route);
      if (d.requiresAuth) {
        say(d.message || 'Please sign in first.', false, { requiresAuth: true });
        return;
      }
      // A variant question ("which size?") is a clarification, not a failure.
      say(d.message || r.message || (d.success ? 'Done.' : 'That did not work.'), d.success !== false || Boolean(d.needsVariant), {
        options: d.needsVariant || d.options ? { action, productId: d.productId || payload?.productId, quantity: payload?.quantity, list: d.options || [] } : null,
      });
    } catch (e) {
      say(errorMessage(e), false);
    }
  }, [go, say]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Executes an interpreted action. */
  const execute = useCallback(async (r) => {
    const nav = r.navigation?.route;
    if (r.requiresAuth) {
      say(r.message || 'Please sign in first.', false, { requiresAuth: true });
      if (nav === '/login') navigate('/login', { state: { from: locRef.current.pathname + locRef.current.search } });
      return;
    }
    switch (r.action) {
      case 'APPLY_FILTERS':
      case 'REMOVE_FILTERS':
      case 'CLEAR_FILTERS':
      case 'SORT_PRODUCTS':
        // The route carries the full merged filter state; the listing page reads it from the URL.
        if (nav) go(nav);
        say(r.message, r.success !== false, { resultCount: r.data?.resultCount, problems: r.data?.problems });
        return;
      case 'NAVIGATE':
        if (nav) go(nav);
        say(r.message, r.success !== false);
        return;
      case 'ADD_TO_CART':
      case 'UPDATE_CART_QUANTITY':
      case 'ADD_TO_WISHLIST':
      case 'REMOVE_FROM_CART':
      case 'CHECKOUT':
        if (r.requiresConfirmation) {
          setPending(r);
          setReply({ message: r.confirmationPrompt || r.message, ok: true });
          setPhase('done');
          speak(r.confirmationPrompt || r.message, { enabled: voiceOn });
          return;
        }
        await runExecute(r.action, r.payload, false);
        return;
      case 'COMPARE_PRODUCTS':
        say(r.message, r.success !== false, { comparison: r.data?.comparison });
        return;
      case 'SHOW_SIMILAR':
        say(r.message, r.success !== false, { products: r.data?.products });
        return;
      default:
        // RESPOND (orders, knowledge, help…) or a clarification question.
        say(r.message || "Sorry, I couldn't do that.", r.success !== false, { products: r.data?.products, navigation: nav && isSafeInternalRoute(nav) ? r.navigation : null });
    }
  }, [go, navigate, runExecute, say, voiceOn]);

  const interpret = useCallback(async (text) => {
    const t = String(text || '').trim();
    if (!t) return;
    setTranscript(t);
    setReply(null);
    setPhase('processing');
    stopSpeaking();
    const loc = locRef.current;
    const { focusedProductId, visibleProductIds, compareIds } = ctxStore.getState();
    const onListing = loc.pathname === '/products';
    const context = {
      route: (loc.pathname + loc.search).slice(0, 300),
      filters: onListing ? filtersToApiQuery(new URLSearchParams(loc.search), { includePage: false }) : undefined,
      focusedProductId: focusedProductId || undefined,
      visibleProductIds: visibleProductIds.length ? visibleProductIds : undefined,
      compareIds: compareIds.length ? compareIds : undefined,
    };
    try {
      const r = await voiceApi.interpret({ transcript: t.slice(0, 300), context, sessionId });
      await execute(r);
    } catch (e) {
      say(errorMessage(e, 'The voice service is unavailable. Try again or type your command.'), false);
    }
  }, [ctxStore, execute, say]);

  const speech = useSpeechRecognition({ onFinal: (t) => interpret(t) });
  const recorder = useAudioRecorder({
    onComplete: async (blob) => {
      setPhase('transcribing');
      try {
        const { transcript: t } = await voiceApi.transcribe(blob);
        if (!t) { say("I couldn't make out any words. Please try again.", false); return; }
        interpret(t);
      } catch (e) { say(errorMessage(e), false); setShowText(true); }
    },
  });

  // Reflect recogniser state in the UI phase.
  useEffect(() => { if (speech.listening) setPhase('listening'); }, [speech.listening]);
  useEffect(() => { if (recorder.recording) setPhase('recording'); }, [recorder.recording]);
  useEffect(() => {
    const err = speech.error || recorder.error;
    if (!err || err === 'aborted') return;
    setReply({ message: ERRORS[err] || 'Voice input failed. Type your command below.', ok: false });
    setPhase('error');
    setShowText(true);
  }, [speech.error, recorder.error]);
  useEffect(() => {
    if (phase === 'listening' && !speech.listening && !speech.interim) setPhase((p) => (p === 'listening' ? 'idle' : p));
  }, [speech.listening]); // eslint-disable-line react-hooks/exhaustive-deps

  const serverStt = Boolean(caps?.serverTranscription) && recorder.supported;
  const canVoice = speech.supported || serverStt;

  const startListening = () => {
    stopSpeaking();
    setReply(null);
    setTranscript('');
    if (speech.supported) speech.start();
    else if (serverStt) recorder.start();
    else { setShowText(true); setReply({ message: ERRORS.unsupported, ok: false }); setPhase('error'); }
  };
  const stopListening = () => { if (speech.listening) speech.stop(); if (recorder.recording) recorder.stop(); };
  const cancelListening = () => { speech.cancel(); recorder.cancel(); setPhase('idle'); };

  const close = () => { cancelListening(); stopSpeaking(); setOpen(false); };
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const active = phase === 'listening' || phase === 'recording';
  const busy = phase === 'processing' || phase === 'transcribing';
  const status = {
    idle: canVoice ? 'Tap the mic and speak' : 'Type a command below',
    listening: 'Listening…',
    recording: 'Recording… tap stop when done',
    transcribing: 'Transcribing…',
    processing: 'Working on it…',
    done: 'Done',
    error: 'Something went wrong',
  }[phase];

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-slate-900/40 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="voice-title" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="w-full max-w-lg animate-fadeIn rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 id="voice-title" className="text-base font-semibold text-slate-900">Voice shopping</h2>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => { const v = !voiceOn; setVoiceOn(v); writeJSON('ss_voice_tts', v); if (!v) stopSpeaking(); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-pressed={voiceOn} aria-label={voiceOn ? 'Mute spoken replies' : 'Speak replies aloud'}>
              {voiceOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button type="button" onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close voice assistant"><X className="h-5 w-5" /></button>
          </div>
        </div>

        <div className="flex flex-col items-center py-5">
          <div className="relative">
            {active && <span className="absolute inset-0 animate-pulseRing rounded-full bg-brand-400" aria-hidden="true" />}
            <button type="button" onClick={active ? stopListening : startListening} disabled={busy}
              className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition ${active ? 'bg-red-500 hover:bg-red-600' : 'bg-brand-600 hover:bg-brand-700'} disabled:opacity-60`}
              aria-label={active ? 'Stop listening' : 'Start voice command'}>
              {busy ? <Spinner className="h-8 w-8 text-white" /> : active ? <Square className="h-7 w-7 fill-white" /> : canVoice ? <Mic className="h-8 w-8" /> : <MicOff className="h-8 w-8" />}
            </button>
          </div>
          <p className="mt-3 text-sm font-medium text-slate-700" role="status" aria-live="polite">{status}</p>
          {active && <button type="button" onClick={cancelListening} className="mt-1 text-xs font-medium text-slate-500 hover:text-slate-700">Cancel</button>}
          {(speech.interim || transcript) && (
            <p className="mt-3 max-w-full rounded-xl bg-slate-50 px-4 py-2 text-center text-sm text-slate-800">
              <span className="sr-only">You said: </span>“{active ? speech.interim : transcript}”
            </p>
          )}
        </div>

        {reply && (
          <div className={`rounded-2xl border p-3.5 text-sm ${reply.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`} aria-live="polite">
            <p className="flex gap-2">{reply.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}<span className="whitespace-pre-line">{reply.message}</span></p>
            {reply.requiresAuth && <Link to="/login" state={{ from: location.pathname + location.search }} onClick={close} className="mt-2 inline-block font-semibold underline">Sign in</Link>}
            {reply.navigation?.route && <button type="button" onClick={() => go(reply.navigation.route)} className="mt-2 font-semibold underline">Open {reply.navigation.target?.replace(/-/g, ' ')}</button>}
            {reply.options?.list?.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {reply.options.list.slice(0, 12).map((o) => (
                  <button key={o.sku} type="button" className="chip" onClick={() => runExecute(reply.options.action, { productId: reply.options.productId, quantity: reply.options.quantity, variant: { sku: o.sku, size: o.size, color: o.color } })}>
                    {[o.size, o.color].filter(Boolean).join(' · ') || o.sku}
                  </button>
                ))}
              </div>
            )}
            {reply.products?.length > 0 && (
              <ul className="mt-3 space-y-2">
                {reply.products.slice(0, 5).map((p) => (
                  <li key={p.id}><Link to={`/products/${p.slug}`} onClick={close} className="flex items-center gap-3 rounded-lg bg-white p-2 text-slate-800 hover:bg-slate-50">
                    <img src={imageUrl(p.image)} alt="" className="h-10 w-10 rounded bg-slate-100 object-cover" />
                    <span className="min-w-0 flex-1 truncate text-xs">{p.name}</span>
                    <span className="text-xs font-semibold">{formatPrice(p.price)}</span>
                  </Link></li>
                ))}
              </ul>
            )}
            {reply.comparison && (
              <div className="mt-3 overflow-x-auto rounded-lg bg-white">
                <table className="w-full text-xs text-slate-700">
                  <tbody>
                    {reply.comparison.rows.map((row) => (
                      <tr key={row.label} className="border-b border-slate-100 last:border-0">
                        <th scope="row" className="p-2 text-left font-medium text-slate-500">{row.label}</th>
                        {row.values.map((v, i) => <td key={i} className="p-2">{row.type === 'money' ? (v ? formatPrice(v) : '—') : String(v ?? '—')}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="mt-4">
          {showText || !canVoice ? (
            <form onSubmit={(e) => { e.preventDefault(); const t = typed; setTyped(''); interpret(t); }} className="flex gap-2">
              <label htmlFor="voice-text" className="sr-only">Type a command</label>
              <input id="voice-text" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={300} placeholder='e.g. "show Nike shoes under 3000"' className="input" autoFocus />
              <button type="submit" className="btn-primary" disabled={!typed.trim() || busy}>Go</button>
            </form>
          ) : (
            <button type="button" onClick={() => setShowText(true)} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-600"><Keyboard className="h-3.5 w-3.5" aria-hidden="true" /> Type instead</button>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Example commands">
            {EXAMPLES.map((ex) => <button key={ex} type="button" className="chip" disabled={busy} onClick={() => interpret(ex)}>{ex}</button>)}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pending)}
        title="Please confirm"
        message={pending?.confirmationPrompt || pending?.message}
        confirmLabel={pending?.action === 'CHECKOUT' ? 'Yes, go to checkout' : 'Yes, do it'}
        danger={pending?.action === 'REMOVE_FROM_CART'}
        busy={confirmBusy}
        onCancel={() => { setPending(null); say('Okay, I cancelled that.', true); }}
        onConfirm={async () => {
          const p = pending;
          setConfirmBusy(true);
          await runExecute(p.action, p.payload, true);
          setConfirmBusy(false);
          setPending(null);
        }}
      />
    </div>
  );
}

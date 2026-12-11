import { useCallback, useEffect, useRef, useState } from 'react';

const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

/**
 * Browser speech-to-text (Web Speech API). Only starts on an explicit user gesture and never
 * records in the background. `supported` is false in browsers without the API (e.g. Firefox).
 */
export function useSpeechRecognition({ lang = 'en-IN', onFinal } = {}) {
  const recRef = useRef(null);
  const finalRef = useRef('');
  const onFinalRef = useRef(onFinal);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);
  onFinalRef.current = onFinal;

  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* noop */ } }, []);

  const start = useCallback(() => {
    if (!SR) { setError('unsupported'); return false; }
    try { recRef.current?.abort(); } catch { /* noop */ }
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    finalRef.current = '';
    setInterim('');
    setError(null);
    rec.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i += 1) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) finalRef.current = text;
      }
      setInterim(text);
    };
    rec.onerror = (e) => { setError(e.error || 'error'); };
    rec.onend = () => {
      setListening(false);
      const t = finalRef.current.trim();
      if (t) onFinalRef.current?.(t);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      return true;
    } catch {
      setError('start-failed');
      return false;
    }
  }, [lang]);

  /** Stop: finish and process what was heard. */
  const stop = useCallback(() => { try { recRef.current?.stop(); } catch { /* noop */ } }, []);
  /** Cancel: discard what was heard. */
  const cancel = useCallback(() => {
    finalRef.current = '';
    try { recRef.current?.abort(); } catch { /* noop */ }
    setListening(false);
    setInterim('');
  }, []);

  return { supported: Boolean(SR), listening, interim, error, start, stop, cancel, setError };
}

/**
 * Fallback: records a short clip with MediaRecorder so it can be sent to the backend
 * transcription endpoint (only offered when /voice/capabilities says it is configured).
 */
export function useAudioRecorder({ maxMs = 15000, onComplete } = {}) {
  const mediaRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const cancelledRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState(null);
  onCompleteRef.current = onComplete;
  const supported = typeof window !== 'undefined' && Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

  const cleanup = () => {
    clearTimeout(timerRef.current);
    mediaRef.current?.stream?.getTracks().forEach((t) => t.stop());
    mediaRef.current = null;
    setRecording(false);
  };
  useEffect(() => () => { cancelledRef.current = true; cleanup(); }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!supported) { setError('unsupported'); return false; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'].find((m) => window.MediaRecorder.isTypeSupported?.(m));
      const rec = new window.MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      cancelledRef.current = false;
      rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        cleanup();
        if (!cancelledRef.current && blob.size > 0) onCompleteRef.current?.(blob);
      };
      mediaRef.current = rec;
      rec.start();
      setRecording(true);
      timerRef.current = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, maxMs);
      return true;
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture');
      cleanup();
      return false;
    }
  }, [supported, maxMs]);

  const stop = useCallback(() => { if (mediaRef.current?.state === 'recording') mediaRef.current.stop(); }, []);
  const cancel = useCallback(() => { cancelledRef.current = true; if (mediaRef.current?.state === 'recording') mediaRef.current.stop(); else cleanup(); }, []);
  return { supported, recording, error, start, stop, cancel };
}

/** Text-to-speech for assistant replies (speechSynthesis). */
export function speak(text, { enabled = true, lang = 'en-IN' } = {}) {
  if (!enabled || typeof window === 'undefined' || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/[*_`#]/g, '').slice(0, 400));
    u.lang = lang;
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  } catch { /* speech synthesis unavailable */ }
}
export function stopSpeaking() {
  try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
}

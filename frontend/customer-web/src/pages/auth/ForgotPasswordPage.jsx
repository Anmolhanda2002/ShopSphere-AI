import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../../services/api';
import { errorMessage } from '../../utils/format';
import AuthShell from './AuthShell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { document.title = 'Forgot password — ShopSphere'; }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { const r = await authApi.forgotPassword(email.trim()); setDone(r.message); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to set a new password." footer={<Link to="/login" className="font-semibold text-brand-600 hover:underline">Back to sign in</Link>}>
      {done ? <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{done}</p> : (
        <form onSubmit={submit} className="space-y-4">
          <div><label htmlFor="fp-email" className="label">Email</label><input id="fp-email" type="email" required autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button type="submit" className="btn-primary w-full py-3" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
    </AuthShell>
  );
}

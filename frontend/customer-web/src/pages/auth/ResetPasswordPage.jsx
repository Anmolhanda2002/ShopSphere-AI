import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/uiStore';
import { errorMessage } from '../../utils/format';
import AuthShell, { passwordProblem } from './AuthShell';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  useEffect(() => { document.title = 'Set a new password — ShopSphere'; }, []);
  const submit = async (e) => {
    e.preventDefault();
    const p = passwordProblem(pw);
    if (p) { setError(p); return; }
    if (pw !== pw2) { setError('Passwords do not match'); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await authApi.resetPassword(token, pw);
      useAuthStore.getState().clear(); // the server revoked existing sessions
      toast.success(r.message || 'Password updated. Please sign in.');
      navigate('/login', { replace: true });
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  if (!token || token.length < 10) {
    return <AuthShell title="Invalid link" subtitle="This password reset link is missing or malformed."><Link to="/forgot-password" className="btn-primary w-full">Request a new link</Link></AuthShell>;
  }
  return (
    <AuthShell title="Set a new password">
      <form onSubmit={submit} className="space-y-4">
        <div><label htmlFor="np" className="label">New password</label><input id="np" type="password" autoComplete="new-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} required /></div>
        <div><label htmlFor="np2" className="label">Confirm new password</label><input id="np2" type="password" autoComplete="new-password" className="input" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
      </form>
    </AuthShell>
  );
}

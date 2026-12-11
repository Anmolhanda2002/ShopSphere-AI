import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthActions } from '../../hooks/useAuthActions';
import { toast } from '../../store/uiStore';
import { errorMessage } from '../../utils/format';
import AuthShell from './AuthShell';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { login } = useAuthActions();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from && location.state.from.startsWith('/') ? location.state.from : '/';
  useEffect(() => { document.title = 'Sign in — ShopSphere'; }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await login({ email: email.trim(), password });
      toast.success(`Welcome back, ${d.user?.name?.split(' ')[0] || ''}`.trim());
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Sign in failed'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Sign in" subtitle="Your guest cart is kept and merged when you sign in." footer={<>New to ShopSphere? <Link to="/register" state={location.state} className="font-semibold text-brand-600 hover:underline">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div><label htmlFor="email" className="label">Email</label><input id="email" type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div>
          <div className="flex items-center justify-between"><label htmlFor="password" className="label">Password</label><Link to="/forgot-password" className="mb-1.5 text-xs font-medium text-brand-600 hover:underline">Forgot password?</Link></div>
          <input id="password" type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthShell>
  );
}

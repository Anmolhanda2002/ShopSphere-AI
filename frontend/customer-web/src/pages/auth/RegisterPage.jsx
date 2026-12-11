import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthActions } from '../../hooks/useAuthActions';
import { toast } from '../../store/uiStore';
import { errorMessage } from '../../utils/format';
import { Field } from '../../components/common/ui';
import AuthShell, { passwordProblem } from './AuthShell';

export default function RegisterPage() {
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState(null);
  const { register } = useAuthActions();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from && location.state.from.startsWith('/') ? location.state.from : '/';
  useEffect(() => { document.title = 'Create account — ShopSphere'; }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (f.name.trim().length < 2) errs.name = 'Enter your name';
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) errs.email = 'Enter a valid email';
    if (f.phone && !/^\+?[0-9]{10,13}$/.test(f.phone.trim())) errs.phone = 'Enter a valid phone number';
    const pw = passwordProblem(f.password);
    if (pw) errs.password = pw;
    if (f.confirm !== f.password) errs.confirm = 'Passwords do not match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setServerError(null);
    try {
      await register({ name: f.name.trim(), email: f.email.trim(), password: f.password, ...(f.phone.trim() ? { phone: f.phone.trim() } : {}) });
      toast.success('Account created. Check your email to verify your address.');
      navigate(from, { replace: true });
    } catch (err) {
      setServerError(errorMessage(err, 'Registration failed'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Create your account" subtitle="Track orders, save addresses and keep a wishlist." footer={<>Already have an account? <Link to="/login" state={location.state} className="font-semibold text-brand-600 hover:underline">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" id="r-name" error={errors.name}><input id="r-name" autoComplete="name" className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Email" id="r-email" error={errors.email}><input id="r-email" type="email" autoComplete="email" className="input" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone (optional)" id="r-phone" error={errors.phone}><input id="r-phone" type="tel" autoComplete="tel" className="input" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Password" id="r-pw" error={errors.password} hint="At least 8 characters with a letter and a number"><input id="r-pw" type="password" autoComplete="new-password" className="input" value={f.password} onChange={set('password')} /></Field>
        <Field label="Confirm password" id="r-pw2" error={errors.confirm}><input id="r-pw2" type="password" autoComplete="new-password" className="input" value={f.confirm} onChange={set('confirm')} /></Field>
        {serverError && <p className="text-sm text-red-600" role="alert">{serverError}</p>}
        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="text-xs text-slate-500">By creating an account you agree to our <Link to="/pages/terms" className="underline">Terms</Link> and <Link to="/pages/privacy-policy" className="underline">Privacy policy</Link>.</p>
      </form>
    </AuthShell>
  );
}

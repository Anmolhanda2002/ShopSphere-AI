import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MailWarning } from 'lucide-react';
import { accountApi, authApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/uiStore';
import { errorMessage, formatDate, formatPrice } from '../../utils/format';
import { Field } from '../../components/common/ui';
import RecentlyViewed from '../../components/product/RecentlyViewed';
import { passwordProblem } from '../auth/AuthShell';

export default function ProfilePage() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const clear = useAuthStore((s) => s.clear);
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [prefs, setPrefs] = useState(user?.preferences || { notifications: {} });

  useEffect(() => { document.title = 'My profile — ShopSphere'; }, []);
  useEffect(() => {
    // Refresh the profile from the server so the page always shows current data.
    authApi.me().then((u) => { setUser(u); setName(u.name || ''); setPhone(u.phone || ''); setPrefs(u.preferences || { notifications: {} }); }).catch(() => {});
  }, [setUser]);

  const saveProfile = async (e) => {
    e.preventDefault();
    if (phone && !/^\+?[0-9]{10,13}$/.test(phone.trim())) { toast.error('Enter a valid phone number'); return; }
    setSaving(true);
    try {
      const u = await accountApi.updateProfile({ name: name.trim(), phone: phone.trim() });
      setUser({ ...user, ...u });
      toast.success('Profile updated');
    } catch (err) { toast.error(errorMessage(err)); } finally { setSaving(false); }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    const p = passwordProblem(pw.newPassword);
    if (p) { toast.error(p); return; }
    setPwBusy(true);
    try {
      const r = await authApi.changePassword(pw);
      toast.success(r.message || 'Password changed');
      clear();
      navigate('/login', { replace: true });
    } catch (err) { toast.error(errorMessage(err)); } finally { setPwBusy(false); }
  };

  const togglePref = async (path, value) => {
    const next = path === 'marketing' || path === 'personalization'
      ? { ...prefs, [path]: value }
      : { ...prefs, notifications: { ...(prefs.notifications || {}), [path]: value } };
    setPrefs(next);
    try {
      const body = path === 'marketing' || path === 'personalization' ? { [path]: value } : { notifications: { [path]: value } };
      await accountApi.updatePreferences(body);
      toast.success('Preferences saved');
    } catch (err) { toast.error(errorMessage(err)); setPrefs(prefs); }
  };

  const resend = async () => {
    try { const r = await authApi.resendVerification(); toast.success(r.message || 'Verification email sent'); } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <div className="space-y-6">
      {user && !user.emailVerified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2"><MailWarning className="h-4 w-4" aria-hidden="true" />Your email {user.email} is not verified yet.</p>
          <button type="button" className="btn-secondary py-1.5" onClick={resend}>Resend verification email</button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-slate-500">Orders</p><p className="text-xl font-bold">{user?.orderCount ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Total spent</p><p className="text-xl font-bold">{formatPrice(user?.totalSpent || 0)}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Member since</p><p className="text-xl font-bold">{formatDate(user?.createdAt, { month: 'short', year: 'numeric' })}</p></div>
      </div>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold text-slate-900">Personal details</h2>
        <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" id="p-name"><input id="p-name" className="input" minLength={2} maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email" id="p-email"><input id="p-email" className="input" value={user?.email || ''} disabled /></Field>
          <Field label="Phone" id="p-phone"><input id="p-phone" className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <div className="flex items-end"><button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></div>
        </form>
      </section>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold text-slate-900">Notification preferences</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {[['inApp', 'In-app notifications'], ['email', 'Email'], ['sms', 'SMS'], ['push', 'Push notifications']].map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={Boolean(prefs.notifications?.[k])} onChange={(e) => togglePref(k, e.target.checked)} />{label}</label>
          ))}
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={Boolean(prefs.marketing)} onChange={(e) => togglePref('marketing', e.target.checked)} />Offers & marketing emails</label>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={Boolean(prefs.personalization)} onChange={(e) => togglePref('personalization', e.target.checked)} />Personalised recommendations</label>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold text-slate-900">Change password</h2>
        <form onSubmit={changePassword} className="grid gap-4 sm:grid-cols-2">
          <Field label="Current password" id="cp-cur"><input id="cp-cur" type="password" autoComplete="current-password" className="input" required value={pw.currentPassword} onChange={(e) => setPw((x) => ({ ...x, currentPassword: e.target.value }))} /></Field>
          <Field label="New password" id="cp-new" hint="8+ characters with a letter and a number"><input id="cp-new" type="password" autoComplete="new-password" className="input" required value={pw.newPassword} onChange={(e) => setPw((x) => ({ ...x, newPassword: e.target.value }))} /></Field>
          <div><button type="submit" className="btn-secondary" disabled={pwBusy}>{pwBusy ? 'Updating…' : 'Update password'}</button><p className="mt-1 text-xs text-slate-500">You'll be signed out on all devices.</p></div>
        </form>
      </section>
      <RecentlyViewed />
    </div>
  );
}

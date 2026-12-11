import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { get, patch, post, put } from '../../services/api';
import { Badge, Card, Field, PageHeader, Spinner, Toggle } from '../../components/ui';
import { errorMessage, hasPermission, humanize, toPaise, toRupees } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const canContent = hasPermission(user, 'content:write');
  return (
    <div>
      <PageHeader title="Settings" description="Your account and store-wide configuration" />
      <div className="grid gap-5 lg:grid-cols-2">
        <ProfileCard />
        <PasswordCard />
        {canContent && <StoreCard />}
        <PermissionsCard />
      </div>
    </div>
  );
}

function ProfileCard() {
  const user = useAuthStore((s) => s.user);
  const [v, setV] = useState({ name: user?.name || '', phone: user?.phone || '' });
  const save = useApiMutation((b) => patch('/users/me', b), {
    success: 'Profile updated',
    onSuccess: async () => { const me = await get('/auth/me'); useAuthStore.getState().setUser(me.data); },
  });
  const phoneOk = !v.phone || /^\+?[0-9]{10,13}$/.test(v.phone);
  return (
    <Card title="My profile" actions={<button type="button" className="btn-primary py-1 text-xs" disabled={save.isPending || v.name.trim().length < 2 || !phoneOk} onClick={() => save.mutate({ name: v.name.trim(), phone: v.phone })}>{save.isPending && <Spinner />}Save</button>}>
      <div className="space-y-3">
        <Field label="Name">{(i) => <input id={i} className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
        <Field label="Email" hint="Ask a Super Admin to change your sign-in email">{(i) => <input id={i} className="input" value={user?.email || ''} disabled />}</Field>
        <Field label="Phone" error={!phoneOk ? '10–13 digits, optional leading +' : undefined}>{(i) => <input id={i} className="input" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />}</Field>
        <p className="text-sm text-slate-600">Role: <Badge tone="indigo">{humanize(user?.role)}</Badge></p>
      </div>
    </Card>
  );
}

function PasswordCard() {
  const navigate = useNavigate();
  const [v, setV] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const rulesOk = v.newPassword.length >= 8 && /[A-Za-z]/.test(v.newPassword) && /\d/.test(v.newPassword);
  const valid = v.currentPassword && rulesOk && v.newPassword === v.confirm;
  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await post('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword });
      toast.success('Password changed. Please sign in again.');
      useAuthStore.getState().clear();
      navigate('/login', { replace: true });
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <Card title="Change password">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Current password">{(i) => <input id={i} type="password" autoComplete="current-password" className="input" value={v.currentPassword} onChange={(e) => setV({ ...v, currentPassword: e.target.value })} />}</Field>
        <Field label="New password" hint="At least 8 characters with a letter and a number" error={v.newPassword && !rulesOk ? 'Does not meet the password rules' : undefined}>{(i) => <input id={i} type="password" autoComplete="new-password" className="input" value={v.newPassword} onChange={(e) => setV({ ...v, newPassword: e.target.value })} />}</Field>
        <Field label="Confirm new password" error={v.confirm && v.confirm !== v.newPassword ? 'Passwords do not match' : undefined}>{(i) => <input id={i} type="password" autoComplete="new-password" className="input" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} />}</Field>
        <button type="submit" className="btn-primary" disabled={!valid || busy}>{busy && <Spinner />}Change password</button>
        <p className="text-xs text-slate-400">You will be signed out on all devices.</p>
      </form>
    </Card>
  );
}

function StoreCard() {
  const q = useApiQuery('content', '/admin/content', { kind: 'setting' });
  const store = useMemo(() => (q.data?.data || []).find((b) => b.key === 'store')?.config, [q.data]);
  const [v, setV] = useState(null);
  useEffect(() => {
    if (!q.data) return;
    const s = store || {};
    setV({ name: s.name || '', tagline: s.tagline || '', currency: s.currency || 'INR', codEnabled: s.codEnabled !== false, freeShippingThreshold: toRupees(s.freeShippingThreshold) });
  }, [q.data, store]);
  const save = useApiMutation((config) => put('/admin/content/setting/store', { config }), { invalidate: ['content'], success: 'Store settings saved' });
  if (!v) return <Card title="Store"><Spinner /></Card>;
  return (
    <Card title="Store" actions={<button type="button" className="btn-primary py-1 text-xs" disabled={save.isPending} onClick={() => save.mutate({ ...store, name: v.name, tagline: v.tagline, currency: v.currency, codEnabled: v.codEnabled, freeShippingThreshold: toPaise(v.freeShippingThreshold) ?? 0 })}>{save.isPending && <Spinner />}Save</button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Store name">{(i) => <input id={i} className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
        <Field label="Tagline">{(i) => <input id={i} className="input" value={v.tagline} onChange={(e) => setV({ ...v, tagline: e.target.value })} />}</Field>
        <Field label="Currency">{(i) => <input id={i} className="input" value={v.currency} disabled />}</Field>
        <Field label="Free shipping above (₹)" hint="Displayed on the storefront">{(i) => <input id={i} type="number" min="0" step="1" className="input" value={v.freeShippingThreshold} onChange={(e) => setV({ ...v, freeShippingThreshold: e.target.value })} />}</Field>
        <div className="sm:col-span-2"><Toggle checked={v.codEnabled} onChange={(x) => setV({ ...v, codEnabled: x })} label="Cash on Delivery shown as available" /></div>
      </div>
      <p className="mt-3 text-xs text-amber-700">Note: these values are published to the storefront via /content/settings. Checkout fees and COD acceptance are currently enforced by the backend's own configuration, not by these fields.</p>
      <p className="mt-2 text-xs text-slate-500">Announcement bar, contact details and footer links live under <Link to="/content" className="text-brand-600 hover:underline">Content → Settings</Link>.</p>
    </Card>
  );
}

function PermissionsCard() {
  const user = useAuthStore((s) => s.user);
  return (
    <Card title="My permissions">
      <p className="mb-2 text-xs text-slate-500">Granted by your role. Navigation and actions you lack are hidden; the API enforces the same rules.</p>
      <div className="flex flex-wrap gap-1.5">{(user?.permissions || []).map((p) => <Badge key={p} tone="slate"><span className="font-mono">{p}</span></Badge>)}</div>
      {!user?.permissions?.length && <p className="text-sm text-slate-500">No permissions assigned.</p>}
    </Card>
  );
}

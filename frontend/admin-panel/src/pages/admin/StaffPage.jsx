import { useEffect, useMemo, useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { patch, post, put } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Badge, Card, Field, Modal, PageHeader, QueryState, Spinner, Tabs } from '../../components/ui';
import { formatDate, humanize } from '../../utils/format';
import { STAFF_ROLES } from '../../constants';
import { useAuthStore } from '../../store/authStore';

export default function StaffPage() {
  const [tab, setTab] = useState('staff');
  return (
    <div>
      <PageHeader title="Roles & staff" description="Role-based access control. Every permission is enforced by the API; this screen only manages assignments." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'staff', label: 'Staff users' }, { value: 'roles', label: 'Roles & permissions' }]} />
      {tab === 'staff' ? <StaffTab /> : <RolesTab />}
    </div>
  );
}

function StaffTab() {
  const me = useAuthStore((s) => s.user);
  const query = useApiQuery('staff', '/admin/staff');
  const [creating, setCreating] = useState(false);
  const update = useApiMutation(({ id, body }) => patch(`/admin/staff/${id}`, body), { invalidate: ['staff'] });
  const columns = useMemo(() => [
    { header: 'Name', cell: ({ row: { original: u } }) => <div><p className="font-medium">{u.name}{u._id === me?._id && <span className="ml-1 text-xs text-slate-400">(you)</span>}</p><p className="text-xs text-slate-400">{u.email}</p></div> },
    { header: 'Role', cell: ({ row: { original: u } }) => (
      <select className="input w-auto py-1 text-xs" aria-label={`Role for ${u.name}`} value={u.role} disabled={u._id === me?._id || update.isPending}
        onChange={(e) => update.mutate({ id: u._id, body: { role: e.target.value } })}>
        {STAFF_ROLES.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
      </select>
    ) },
    { header: 'Status', cell: ({ row }) => <Badge status={row.original.status} /> },
    { header: 'Last login', cell: ({ row }) => <span className="text-xs">{formatDate(row.original.lastLoginAt, true)}</span> },
    { header: 'Created', cell: ({ row }) => <span className="text-xs">{formatDate(row.original.createdAt)}</span> },
    { header: '', id: 'a', cell: ({ row: { original: u } }) => u._id !== me?._id && (
      <button type="button" className={u.status === 'blocked' ? 'btn-secondary text-xs' : 'btn-secondary text-xs text-red-600'} disabled={update.isPending}
        onClick={() => update.mutate({ id: u._id, body: { status: u.status === 'blocked' ? 'active' : 'blocked' } })}>
        {u.status === 'blocked' ? 'Reactivate' : 'Deactivate'}
      </button>
    ) },
  ], [me, update]);
  return (
    <div>
      <div className="mb-3 flex justify-end"><button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Add staff member</button></div>
      <div className="card"><DataTable columns={columns} query={query} emptyTitle="No staff accounts" /></div>
      {creating && <CreateStaffModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateStaffModal({ onClose }) {
  const [v, setV] = useState({ name: '', email: '', password: '', role: 'customer_support' });
  const save = useApiMutation((b) => post('/admin/staff', b), { invalidate: ['staff'], onSuccess: onClose });
  const pwOk = v.password.length >= 8 && /[A-Za-z]/.test(v.password) && /\d/.test(v.password);
  const valid = v.name.trim().length >= 2 && /\S+@\S+\.\S+/.test(v.email) && pwOk;
  return (
    <Modal open title="Add staff member" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!valid || save.isPending} onClick={() => save.mutate({ ...v, name: v.name.trim(), email: v.email.trim() })}>{save.isPending && <Spinner />}Create</button></>}>
      <div className="space-y-3">
        <Field label="Name">{(i) => <input id={i} className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
        <Field label="Email">{(i) => <input id={i} type="email" className="input" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}</Field>
        <Field label="Temporary password" hint="At least 8 characters with a letter and a number. Share it securely; ask them to change it after signing in." error={v.password && !pwOk ? 'Password does not meet the rules' : undefined}>
          {(i) => <input id={i} type="password" autoComplete="new-password" className="input" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />}
        </Field>
        <Field label="Role">{(i) => <select id={i} className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}</select>}</Field>
      </div>
    </Modal>
  );
}

function RolesTab() {
  const q = useApiQuery('roles', '/admin/roles');
  return (
    <QueryState query={q}>
      {({ data }) => {
        const roles = data.roles.length ? data.roles : Object.entries(data.definitions).filter(([k]) => k !== 'customer').map(([key, d]) => ({ key, name: d.name, permissions: d.permissions, notSeeded: true }));
        return (
          <div className="grid gap-4 lg:grid-cols-2">
            {roles.filter((r) => r.key !== 'customer').map((r) => <RoleCard key={r.key} role={r} all={data.permissions} defaults={data.definitions[r.key]?.permissions || []} />)}
          </div>
        );
      }}
    </QueryState>
  );
}

function RoleCard({ role, all, defaults }) {
  const locked = role.key === 'super_admin' || role.notSeeded;
  const [perms, setPerms] = useState(role.permissions || []);
  useEffect(() => setPerms(role.permissions || []), [role.permissions]);
  const dirty = perms.length !== role.permissions.length || perms.some((p) => !role.permissions.includes(p));
  const save = useApiMutation((permissions) => put(`/admin/roles/${role.key}`, { permissions }), { invalidate: ['roles'] });
  const groups = useMemo(() => {
    const g = {};
    for (const p of all) { const [mod] = p.split(':'); (g[mod] ||= []).push(p); }
    return g;
  }, [all]);
  return (
    <Card title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />{role.name} <span className="font-mono text-xs font-normal text-slate-400">{role.key}</span></span>} actions={!locked && (
      <div className="flex gap-2">
        <button type="button" className="btn-ghost text-xs" onClick={() => setPerms(defaults)}>Reset to default</button>
        <button type="button" className="btn-primary py-1 text-xs" disabled={!dirty || save.isPending} onClick={() => save.mutate(perms)}>{save.isPending && <Spinner />}Save</button>
      </div>
    )}>
      {role.key === 'super_admin' && <p className="mb-2 text-xs text-slate-500">Super Admin always has every permission and cannot be edited.</p>}
      {role.notSeeded && <p className="mb-2 text-xs text-amber-700">Role not seeded in the database yet — showing built-in defaults (run the seeder to make it editable).</p>}
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {Object.entries(groups).map(([mod, list]) => (
          <fieldset key={mod}>
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">{humanize(mod)}</legend>
            {list.map((p) => (
              <label key={p} className="flex items-center gap-2 text-sm">
                <input type="checkbox" disabled={locked} checked={perms.includes(p)} onChange={(e) => setPerms(e.target.checked ? [...perms, p] : perms.filter((x) => x !== p))} />
                <span className="font-mono text-xs">{p}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </Card>
  );
}

import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { hasPermission } from '../utils/format';
import { Spinner } from '../components/ui';
import { NAV } from '../constants';

export function RequireAuth({ children }) {
  const { status, user } = useAuthStore();
  const loc = useLocation();
  if (status === 'idle' || status === 'loading') return <div className="flex h-screen items-center justify-center"><Spinner className="h-6 w-6 text-brand-600" /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return children;
}

/** UI convenience only — every admin endpoint enforces the same permission on the backend. */
export function RequirePermission({ perm, children }) {
  const user = useAuthStore((s) => s.user);
  if (hasPermission(user, perm)) return children;
  if (perm === 'dashboard:read') {
    const first = NAV.find((n) => hasPermission(user, n.perm));
    if (first) return <Navigate to={first.to} replace />;
  }
  return (
    <div className="card flex flex-col items-center p-10 text-center">
      <ShieldAlert className="mb-3 h-10 w-10 text-amber-500" aria-hidden="true" />
      <p className="font-medium">You don't have access to this module</p>
      <p className="mt-1 text-sm text-slate-500">Ask a Super Admin to grant the <code>{perm}</code> permission to your role.</p>
    </div>
  );
}

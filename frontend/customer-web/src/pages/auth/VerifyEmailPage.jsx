import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { authApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { errorMessage } from '../../utils/format';
import { Spinner } from '../../components/common/ui';
import AuthShell from './AuthShell';

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState({ status: token ? 'loading' : 'error', message: token ? '' : 'This verification link is missing its token.' });
  const ran = useRef(false);
  useEffect(() => {
    document.title = 'Verify email — ShopSphere';
    if (!token || ran.current) return;
    ran.current = true; // tokens are single-use; avoid the StrictMode double call
    authApi.verifyEmail(token)
      .then((r) => {
        setState({ status: 'ok', message: r.message || 'Email verified' });
        const { user, setUser } = useAuthStore.getState();
        if (user) setUser({ ...user, emailVerified: true });
      })
      .catch((e) => setState({ status: 'error', message: errorMessage(e) }));
  }, [token]);
  return (
    <AuthShell title="Email verification">
      {state.status === 'loading' && <p className="flex items-center gap-2 text-sm text-slate-600"><Spinner /> Verifying…</p>}
      {state.status === 'ok' && <div className="space-y-4"><p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-5 w-5" aria-hidden="true" />{state.message}</p><Link to="/" className="btn-primary w-full">Start shopping</Link></div>}
      {state.status === 'error' && <div className="space-y-4"><p className="flex items-center gap-2 text-sm text-red-600" role="alert"><XCircle className="h-5 w-5" aria-hidden="true" />{state.message}</p><Link to="/account/profile" className="btn-secondary w-full">Resend from your profile</Link></div>}
    </AuthShell>
  );
}

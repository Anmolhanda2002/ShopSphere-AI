import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '../services/api';
import { useAuthStore } from '../store/authStore';

/** Login / register / logout with cache resets (the guest cart is merged server-side on login). */
export function useAuthActions() {
  const qc = useQueryClient();
  const setSession = useAuthStore((s) => s.setSession);
  const clear = useAuthStore((s) => s.clear);

  const afterSessionChange = () => {
    qc.invalidateQueries({ queryKey: ['cart'] });
    qc.removeQueries({ queryKey: ['wishlist'] });
    qc.removeQueries({ queryKey: ['account'] });
    qc.invalidateQueries({ queryKey: ['recommendations'] });
  };

  return {
    async login(values) {
      const data = await authApi.login(values);
      setSession(data);
      afterSessionChange();
      return data;
    },
    async register(values) {
      const data = await authApi.register(values);
      setSession(data);
      afterSessionChange();
      return data;
    },
    async logout() {
      try { await authApi.logout(); } catch { /* the session is cleared locally regardless */ }
      clear();
      afterSessionChange();
    },
  };
}

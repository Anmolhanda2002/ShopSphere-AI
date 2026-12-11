import { create } from 'zustand';

/**
 * Auth state. The access token lives in memory only (never localStorage); the refresh token is an
 * httpOnly SameSite=strict cookie (ss_rt) the browser sends to /api/v1/auth/refresh.
 */
export const useAuthStore = create((set) => ({
  user: null,
  accessToken: null,
  status: 'idle', // idle | loading | authenticated | anonymous
  setSession: ({ user, accessToken }) => set((s) => ({ user: user ?? s.user, accessToken, status: 'authenticated' })),
  setUser: (user) => set({ user }),
  setStatus: (status) => set({ status }),
  clear: () => set({ user: null, accessToken: null, status: 'anonymous' }),
}));

export const useIsAuthenticated = () => useAuthStore((s) => s.status === 'authenticated');

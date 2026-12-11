import { create } from 'zustand';

/** Auth state. The access token is kept in memory only (never localStorage). */
export const useAuthStore = create((set) => ({
  user: null,
  accessToken: null,
  status: 'idle', // idle | loading | authenticated | anonymous
  setSession: ({ user, accessToken }) => set((s) => ({ user: user ? { ...s.user, ...user } : s.user, accessToken, status: 'authenticated' })),
  setUser: (user) => set({ user }),
  setStatus: (status) => set({ status }),
  clear: () => set({ user: null, accessToken: null, status: 'anonymous' }),
}));

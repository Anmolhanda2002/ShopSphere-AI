import { create } from 'zustand';

let id = 0;
export const useToastStore = create((set) => ({
  toasts: [],
  push: (message, tone = 'success') => {
    id += 1;
    const t = { id, message, tone };
    set((s) => ({ toasts: [...s.toasts.slice(-4), t] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), tone === 'error' ? 7000 : 4000);
  },
  dismiss: (tid) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== tid) })),
}));

export const toast = {
  success: (m) => useToastStore.getState().push(m, 'success'),
  error: (m) => useToastStore.getState().push(m, 'error'),
  info: (m) => useToastStore.getState().push(m, 'info'),
};

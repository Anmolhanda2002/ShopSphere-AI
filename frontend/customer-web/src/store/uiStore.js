import { create } from 'zustand';

let toastId = 0;

/** Global UI state: toasts, chat widget, voice panel, quick view, mobile menu. */
export const useUiStore = create((set, get) => ({
  toasts: [],
  toast: (message, type = 'success', ms = 3500) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, type }] }));
    setTimeout(() => get().dismissToast(id), ms);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  chatOpen: false,
  setChatOpen: (chatOpen) => set({ chatOpen }),
  voiceOpen: false,
  setVoiceOpen: (voiceOpen) => set({ voiceOpen }),
  quickViewSlug: null,
  setQuickView: (quickViewSlug) => set({ quickViewSlug }),
  mobileMenuOpen: false,
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
}));

export const toast = {
  success: (m) => useUiStore.getState().toast(m, 'success'),
  error: (m) => useUiStore.getState().toast(m, 'error', 5000),
  info: (m) => useUiStore.getState().toast(m, 'info'),
};

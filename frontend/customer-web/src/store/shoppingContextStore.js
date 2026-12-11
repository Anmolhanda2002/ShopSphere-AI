import { create } from 'zustand';

/**
 * What the shopper is currently looking at. Sent as `context` to /voice/interpret and /ai/chat so
 * commands like "add this to my cart", "the second one" or "compare these two" resolve to real
 * product ids the user can see.
 */
export const useShoppingContext = create((set) => ({
  focusedProductId: null,
  visibleProductIds: [],
  compareIds: [],
  setFocusedProduct: (focusedProductId) => set({ focusedProductId }),
  setVisibleProducts: (ids) => set({ visibleProductIds: (ids || []).filter((x) => /^[a-f0-9]{24}$/.test(x)).slice(0, 50) }),
  toggleCompare: (id) => set((s) => {
    if (s.compareIds.includes(id)) return { compareIds: s.compareIds.filter((x) => x !== id) };
    return { compareIds: [...s.compareIds, id].slice(-4) };
  }),
  clearCompare: () => set({ compareIds: [] }),
}));

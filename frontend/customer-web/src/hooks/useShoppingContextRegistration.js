import { useEffect } from 'react';
import { useShoppingContext } from '../store/shoppingContextStore';

/** Registers the products a page shows (in order) for "the first one"-style voice/chat references. */
export function useRegisterVisibleProducts(products) {
  const setVisible = useShoppingContext((s) => s.setVisibleProducts);
  const key = (products || []).map((p) => p._id || p.id).join(',');
  useEffect(() => {
    setVisible(key ? key.split(',') : []);
    return () => setVisible([]);
  }, [key, setVisible]);
}

/** Registers the product currently open so "add this to my cart" resolves to it. */
export function useRegisterFocusedProduct(id) {
  const setFocused = useShoppingContext((s) => s.setFocusedProduct);
  useEffect(() => {
    setFocused(id || null);
    return () => setFocused(null);
  }, [id, setFocused]);
}

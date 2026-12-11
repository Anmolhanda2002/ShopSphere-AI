import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cartApi } from '../services/api';
import { toast } from '../store/uiStore';
import { errorMessage } from '../utils/format';
import { useAuthStore } from '../store/authStore';

export const CART_KEY = ['cart'];

/** Server cart (guest or user). All totals are computed by the backend. */
export function useCart() {
  const status = useAuthStore((s) => s.status);
  return useQuery({
    queryKey: CART_KEY,
    queryFn: () => cartApi.get(),
    enabled: status !== 'idle' && status !== 'loading',
    staleTime: 15_000,
  });
}

export function useCartCount() {
  const { data } = useCart();
  return data?.totals?.itemCount ?? data?.items?.reduce((s, i) => s + i.quantity, 0) ?? 0;
}

export function useCartMutations() {
  const qc = useQueryClient();
  const setCart = (cart) => {
    if (cart && cart.items) qc.setQueryData(CART_KEY, cart); else qc.invalidateQueries({ queryKey: CART_KEY });
    qc.invalidateQueries({ queryKey: ['checkout'] }); // checkout totals are re-validated server-side
  };
  const onError = (e) => toast.error(errorMessage(e));

  const add = useMutation({
    mutationFn: ({ productId, variantSku, quantity = 1 }) => cartApi.add({ productId, variantSku, quantity }),
    onSuccess: (r) => { setCart(r.data); toast.success(r.message || 'Added to cart'); },
    onError,
  });
  const update = useMutation({
    mutationFn: ({ itemId, ...body }) => cartApi.update(itemId, body),
    onSuccess: setCart,
    onError,
  });
  const remove = useMutation({
    mutationFn: (itemId) => cartApi.remove(itemId),
    onSuccess: (c) => { setCart(c); toast.info('Item removed'); },
    onError,
  });
  const applyCoupon = useMutation({
    mutationFn: (code) => cartApi.applyCoupon(code),
    onSuccess: (c) => {
      setCart(c);
      if (c.coupon && c.coupon.valid === false) toast.error(c.coupon.message || 'Coupon is not applicable');
      else toast.success(`Coupon ${c.coupon?.code || ''} applied`);
    },
    onError,
  });
  const removeCoupon = useMutation({ mutationFn: () => cartApi.removeCoupon(), onSuccess: setCart, onError });
  return { add, update, remove, applyCoupon, removeCoupon };
}

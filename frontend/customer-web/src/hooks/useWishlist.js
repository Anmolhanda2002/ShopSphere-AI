import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { wishlistApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/uiStore';
import { errorMessage } from '../utils/format';
import { CART_KEY } from './useCart';

export const WISHLIST_KEY = ['wishlist'];

export function useWishlist() {
  const authed = useAuthStore((s) => s.status === 'authenticated');
  return useQuery({ queryKey: WISHLIST_KEY, queryFn: wishlistApi.get, enabled: authed, staleTime: 30_000 });
}

/** Wishlist toggle; guests are sent to sign in (the wishlist is an authenticated feature). */
export function useWishlistToggle() {
  const qc = useQueryClient();
  const authed = useAuthStore((s) => s.status === 'authenticated');
  const navigate = useNavigate();
  const location = useLocation();
  const { data } = useWishlist();
  const ids = new Set((data?.items || []).map((i) => String(i.product?._id)));

  const mutation = useMutation({
    mutationFn: ({ productId, inList }) => (inList ? wishlistApi.remove(productId) : wishlistApi.add(productId)),
    onSuccess: (wl, { inList }) => { qc.setQueryData(WISHLIST_KEY, wl); toast.success(inList ? 'Removed from wishlist' : 'Saved to wishlist'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const toggle = (productId) => {
    if (!authed) {
      toast.info('Sign in to save items to your wishlist');
      navigate('/login', { state: { from: location.pathname + location.search } });
      return;
    }
    mutation.mutate({ productId, inList: ids.has(String(productId)) });
  };
  return { toggle, has: (id) => ids.has(String(id)), isPending: mutation.isPending };
}

export function useMoveToCart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, variantSku }) => wishlistApi.moveToCart(productId, variantSku),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: WISHLIST_KEY });
      qc.invalidateQueries({ queryKey: CART_KEY });
      toast.success('Moved to cart');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

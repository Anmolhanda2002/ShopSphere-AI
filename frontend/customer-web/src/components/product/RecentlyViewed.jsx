import { useQuery } from '@tanstack/react-query';
import ProductRail from './ProductRail';
import { accountApi, catalogApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { getRecentlyViewedIds } from '../../utils/storage';

/** Signed-in: server-side history. Guests: ids kept locally, products fetched from the API. */
export default function RecentlyViewed({ title = 'Recently viewed', excludeId }) {
  const status = useAuthStore((s) => s.status);
  const authed = status === 'authenticated';
  const guestIds = getRecentlyViewedIds().filter((id) => id !== excludeId).slice(0, 12);
  const { data, isLoading } = useQuery({
    queryKey: ['recently-viewed', authed ? 'user' : guestIds.join(',')],
    queryFn: () => (authed ? accountApi.recentlyViewed() : catalogApi.byIds(guestIds)),
    enabled: status !== 'idle' && status !== 'loading' && (authed || guestIds.length > 0),
    staleTime: 60_000,
  });
  const products = (data || []).filter((p) => String(p._id) !== excludeId);
  return <ProductRail title={title} products={products} loading={isLoading && (authed || guestIds.length > 0)} />;
}

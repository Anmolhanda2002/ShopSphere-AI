import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { get } from '../services/api';
import { toast } from '../store/toastStore';
import { errorMessage } from '../utils/format';

/** GET query returning the full envelope ({ data, pagination, meta }). */
export function useApiQuery(key, url, params, options = {}) {
  return useQuery({ queryKey: [key, url, params], queryFn: () => get(url, params), placeholderData: keepPreviousData, ...options });
}

/** Mutation with toast feedback and cache invalidation by query key prefixes. */
export function useApiMutation(fn, { success, invalidate = [], onSuccess } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (res, vars) => {
      if (success !== false) toast.success(typeof success === 'function' ? success(res, vars) : (success || res?.message || 'Saved'));
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onSuccess?.(res, vars);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
}

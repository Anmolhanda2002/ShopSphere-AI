import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/** List filters stored in the URL so pages are shareable/refresh-safe. */
export function useUrlState(defaults = {}) {
  const [sp, setSp] = useSearchParams();
  const state = useMemo(() => {
    const o = { ...defaults };
    for (const [k, v] of sp.entries()) o[k] = v;
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  const update = useCallback((patch, { resetPage = true } = {}) => {
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === '') next.delete(k); else next.set(k, String(v));
      }
      if (resetPage && !('page' in patch)) next.delete('page');
      return next;
    }, { replace: true });
  }, [setSp]);
  return [state, update];
}

/** Strips empty values for API params. */
export const cleanParams = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null));

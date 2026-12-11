import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { catalogApi, contentApi } from '../services/api';

/** Category tree (dynamic — never hardcoded). */
export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: catalogApi.categories, staleTime: 10 * 60_000 });
}

/** Flattened lookup: slug -> { node, parent, root }. */
export function useCategoryIndex() {
  const { data } = useCategories();
  return useMemo(() => {
    const map = new Map();
    const walk = (nodes, parent, root) => {
      for (const n of nodes || []) {
        map.set(n.slug, { node: n, parent, root: root || n });
        walk(n.children, n, root || n);
      }
    };
    walk(data, null, null);
    return map;
  }, [data]);
}

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: contentApi.settings, staleTime: 10 * 60_000 });
}

export function useDebounce(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

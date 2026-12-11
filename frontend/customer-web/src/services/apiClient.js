import axios from 'axios';
import { API_BASE } from '../constants';
import { useAuthStore } from '../store/authStore';
import { getGuestId } from '../utils/storage';

/**
 * Axios instance for the ShopSphere API.
 * - Access token from memory (Zustand) as a Bearer header.
 * - X-Guest-Id on every request (guest cart / chat / voice; the backend ignores it for users).
 * - X-Requested-With on every request (the refresh/logout endpoints require it as CSRF defence).
 * - On 401: ONE shared silent refresh (single-flight) via the httpOnly cookie, then the request is
 *   retried once. If the refresh fails the session is cleared.
 */
export const api = axios.create({ baseURL: API_BASE, withCredentials: true, timeout: 30000 });

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  config.headers = config.headers || {};
  if (token) config.headers.Authorization = `Bearer ${token}`;
  config.headers['X-Guest-Id'] = getGuestId();
  config.headers['X-Requested-With'] = 'XMLHttpRequest';
  return config;
});

let refreshPromise = null;

/** Calls POST /auth/refresh with the cookie. Resolves to the new session or rejects. */
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = api.post('/auth/refresh', { client: 'web' }, { _skipAuthRefresh: true })
      .then((res) => {
        const data = res.data.data;
        useAuthStore.getState().setSession({ user: data.user, accessToken: data.accessToken });
        return data;
      })
      .finally(() => { setTimeout(() => { refreshPromise = null; }, 0); });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config || {};
    const status = error.response?.status;
    const isAuthCall = /\/auth\/(login|register|refresh|logout)/.test(original.url || '');
    if (status === 401 && !original._retry && !original._skipAuthRefresh && !isAuthCall && useAuthStore.getState().accessToken) {
      original._retry = true;
      try {
        const data = await refreshSession();
        original.headers = { ...(original.headers || {}), Authorization: `Bearer ${data.accessToken}` };
        return api(original);
      } catch {
        useAuthStore.getState().clear();
      }
    }
    return Promise.reject(error);
  },
);

/** Unwraps the {success, message, data, pagination, meta} envelope. */
export const unwrap = (res) => res.data.data;
export const unwrapFull = (res) => ({ data: res.data.data, pagination: res.data.pagination, meta: res.data.meta, message: res.data.message });

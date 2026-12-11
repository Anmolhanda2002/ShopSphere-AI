import axios from 'axios';

/**
 * Axios client factory. Access token lives in memory only; the refresh token is an httpOnly
 * SameSite=strict cookie (ss_rt). A 401 triggers ONE shared refresh request (single-flight);
 * concurrent failing requests wait for it and are retried. If refresh fails, onLogout() runs.
 */
export function createApiClient({ baseURL, getToken, onRefreshed, onLogout, adapter }) {
  const client = axios.create({ baseURL, withCredentials: true, timeout: 30000, adapter });
  let refreshPromise = null;

  client.interceptors.request.use((config) => {
    const token = getToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    config.headers['X-Requested-With'] = 'XMLHttpRequest';
    return config;
  });

  const refresh = () => {
    if (!refreshPromise) {
      refreshPromise = client.post('/auth/refresh', {}, { _skipAuthRefresh: true })
        .then((res) => { onRefreshed(res.data.data); return res.data.data.accessToken; })
        .finally(() => { setTimeout(() => { refreshPromise = null; }, 0); });
    }
    return refreshPromise;
  };

  client.interceptors.response.use(
    (res) => res,
    async (error) => {
      const original = error.config || {};
      const status = error.response?.status;
      const isAuthCall = /\/auth\/(admin\/login|login|refresh|logout)/.test(original.url || '');
      if (status === 401 && !original._retry && !original._skipAuthRefresh && !isAuthCall) {
        original._retry = true;
        try {
          const token = await refresh();
          original.headers = { ...(original.headers || {}), Authorization: `Bearer ${token}` };
          return client(original);
        } catch (e) {
          onLogout();
          return Promise.reject(error);
        }
      }
      return Promise.reject(error);
    },
  );
  client.refresh = refresh;
  return client;
}

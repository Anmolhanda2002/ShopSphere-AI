import { API_URL } from '../constants';
import { createApiClient } from './apiClient';
import { useAuthStore } from '../store/authStore';

export const api = createApiClient({
  baseURL: `${API_URL}/api/v1`,
  getToken: () => useAuthStore.getState().accessToken,
  onRefreshed: (data) => useAuthStore.getState().setSession(data),
  onLogout: () => useAuthStore.getState().clear(),
});

/** Unwraps the { success, message, data, pagination, meta } envelope. */
const unwrap = (res) => res.data;
export const get = (url, params) => api.get(url, { params }).then(unwrap);
export const post = (url, body, config) => api.post(url, body, config).then(unwrap);
export const put = (url, body) => api.put(url, body).then(unwrap);
export const patch = (url, body) => api.patch(url, body).then(unwrap);
export const del = (url, config) => api.delete(url, config).then(unwrap);

/** multipart upload helper */
export const upload = (url, field, files, extra = {}) => {
  const form = new FormData();
  for (const f of Array.isArray(files) ? files : [files]) form.append(field, f);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') form.append(k, v);
  return api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then(unwrap);
};

/** Downloads an authenticated file (CSV exports) via blob. */
export async function download(url, params, filename) {
  const res = await api.get(url, { params, responseType: 'blob' });
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Opens authenticated HTML (invoice) in a new window. */
export async function openHtml(url) {
  const w = window.open('', '_blank');
  const res = await api.get(url, { responseType: 'text' });
  if (w) { w.document.open(); w.document.write(res.data); w.document.close(); }
}

export async function login(email, password) {
  const res = await post('/auth/admin/login', { email, password });
  useAuthStore.getState().setSession(res.data);
  return res.data;
}

export async function logout() {
  try { await post('/auth/logout', {}); } finally { useAuthStore.getState().clear(); }
}

/** On app start: try to restore the session from the refresh cookie. */
export async function bootstrapSession() {
  const s = useAuthStore.getState();
  if (s.status === 'loading') return;
  s.setStatus('loading');
  try {
    const res = await api.post('/auth/refresh', {}, { _skipAuthRefresh: true });
    const { user, accessToken } = res.data.data;
    // The refresh cookie is shared with the storefront on the same API host — never admit customers.
    if (!user || user.role === 'customer') throw new Error('not staff');
    useAuthStore.setState({ accessToken });
    const me = await get('/auth/me');
    useAuthStore.getState().setSession({ user: me.data, accessToken: useAuthStore.getState().accessToken });
  } catch {
    useAuthStore.getState().clear();
  }
}

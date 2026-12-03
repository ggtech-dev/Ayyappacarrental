// Fetch wrapper: keeps the short-lived access token in memory and silently
// refreshes it (httpOnly cookie) when it expires.
let accessToken = null;
let refreshing = null;
const listeners = new Set();

export const setToken = (t) => { accessToken = t; };
export const getToken = () => accessToken;
export const onSessionLost = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export class ApiError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields || {}; }
}

export async function refreshSession() {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) { accessToken = null; return null; }
        const d = await r.json();
        accessToken = d.access_token;
        return d;
      })
      .catch(() => null)
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}

export async function api(path, { method = 'GET', body, form, raw, retry = true } = {}) {
  const headers = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api' + path, {
    method, headers, credentials: 'same-origin',
    body: form || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    const s = await refreshSession();
    if (s) return api(path, { method, body, form, raw, retry: false });
    listeners.forEach((fn) => fn());
  }
  if (raw && res.ok) return res;
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.message || `Request failed (${res.status})`, data?.error?.fields);
  }
  return data;
}

/** Opens a private file (ID document / payment proof) using the auth header — URLs are never exposed. */
export async function openPrivateFile(path) {
  const win = window.open('', '_blank');
  try {
    const res = await api(path, { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (win) win.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (win) win.close();
    alert(e.message);
  }
}

export async function downloadFile(path, filename) {
  const res = await api(path, { raw: true });
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

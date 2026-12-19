const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

export function getToken() {
  return localStorage.getItem('campusdrive_token');
}

export function setToken(token) {
  if (token) localStorage.setItem('campusdrive_token', token);
  else localStorage.removeItem('campusdrive_token');
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!(options.body instanceof FormData) && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  baseUrl: API_BASE,
  health: () => request('/health'),
  signup: (body) => request('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }),
  join: (body) => request('/api/auth/join', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  me: () => request('/api/auth/me'),
  listFiles: () => request('/api/files'),
  uploadFile: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/files', { method: 'POST', body: fd });
  },
  deleteFile: (id) => request(`/api/files/${id}`, { method: 'DELETE' }),
  restoreVersion: (fileId, versionId) =>
    request(`/api/files/${fileId}/restore/${versionId}`, { method: 'POST' }),
  createShareLink: (fileId, versionId) =>
    request(`/api/files/${fileId}/share`, {
      method: 'POST',
      body: JSON.stringify(versionId ? { versionId } : {}),
    }),
  getUsage: (tenantId) => request(`/api/tenants/${tenantId}/usage`),
  getActivity: (tenantId) => request(`/api/tenants/${tenantId}/activity`),
  async fetchFileBlob(fileId, versionId, inline = false) {
    const token = getToken();
    const qs = new URLSearchParams();
    if (versionId) qs.set('versionId', versionId);
    if (inline) qs.set('inline', '1');
    const url = `${API_BASE}/api/files/${fileId}/download${qs.toString() ? `?${qs}` : ''}`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const j = await res.json();
        msg = j.error || msg;
      } catch (_) {}
      throw new Error(msg);
    }
    return res.blob();
  },
};

export function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

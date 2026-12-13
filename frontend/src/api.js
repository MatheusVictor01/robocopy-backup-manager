// Cliente da API REST (Robocopy Backup API)
export const API_URL = (import.meta.env?.VITE_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
export const DOCS_URL = `${API_URL}/api-docs`;

export class ApiError extends Error {
  constructor(message, { status = 0, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(`Não foi possível conectar à API em ${API_URL}.`);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // resposta sem corpo JSON
  }

  if (!res.ok) {
    throw new ApiError((data && (data.message || data.error)) || `Erro HTTP ${res.status}`, {
      status: res.status,
      code: data && data.code,
      details: data && data.details,
    });
  }
  return data;
}

/** Verifica se a API responde (usa HEAD na especificação OpenAPI). */
export async function pingApi(signal) {
  const res = await fetch(`${API_URL}/api-docs.json`, { method: 'HEAD', cache: 'no-store', signal });
  if (!res.ok) throw new ApiError(`API respondeu HTTP ${res.status}`, { status: res.status });
}

export const simulateBackup = (payload) => request('/api/backup/simulate', { method: 'POST', body: payload });
export const runBackup = (payload) => request('/api/backup/run', { method: 'POST', body: payload });
export const getJobStatus = (jobId, tail = 300) =>
  request(`/api/backup/status/${encodeURIComponent(jobId)}?tail=${tail}`);

export const stopJob = (jobId) => request(`/api/backup/stop/${encodeURIComponent(jobId)}`, { method: 'POST' });
export const getHistory = (limit = 20) => request(`/api/backup/history?limit=${limit}`);

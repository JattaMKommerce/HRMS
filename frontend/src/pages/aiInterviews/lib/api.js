import hrmsApi, { getApiBaseUrl } from '../../../services/api';

/**
 * API calls for the AI Interviews pages. Staff calls go through the HRMS axios client, so they carry
 * the HRMS sign-in and its token refresh. Paths are written as '/admin/...' and are served under
 * /api/ai-interviews/admin/... .
 */
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || body?.message || `Request failed (${status})`);
    this.status = status;
    this.body = body || {};
    this.code = body?.code;
  }
}

const toApiError = (err) => {
  if (err instanceof ApiError) return err;
  if (!err?.response) return new ApiError(0, { error: 'Cannot reach the server. Check your connection.' });
  return new ApiError(err.response.status, err.response.data);
};

/** Staff API call. body may be an object (JSON) or FormData. */
export async function api(path, { method = 'GET', body, headers = {}, timeout = 120000 } = {}) {
  try {
    const res = await hrmsApi.request({ url: `/ai-interviews${path}`, method, data: body, headers, timeout });
    return res.data;
  } catch (err) {
    throw toApiError(err);
  }
}

/** Downloads a file from an authenticated endpoint. */
export async function download(path, filename) {
  let res;
  try {
    res = await hrmsApi.request({ url: `/ai-interviews${path}`, responseType: 'blob', timeout: 120000 });
  } catch (err) {
    throw toApiError(err);
  }
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Recording playback links come as paths under the API; put the API address in front. */
export const mediaUrl = (path) => (path ? `${getApiBaseUrl()}${path}` : null);

/** Candidate API: the link token is the address, the session key proves this tab verified. */
export function candidateApi(token) {
  let sessionKey = sessionStorage.getItem(`aib.session.${token}`);
  const base = `${getApiBaseUrl()}/ai-interview/${encodeURIComponent(token)}`;
  const call = async (path, { method = 'GET', body, headers = {}, rawBody } = {}) => {
    const h = { ...headers };
    if (sessionKey) h['X-Interview-Session'] = sessionKey;
    let payload = rawBody;
    if (body !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(base + path, { method, headers: h, body: payload, keepalive: method !== 'GET' && !rawBody && (payload?.length || 0) < 60000 });
    } catch {
      throw new ApiError(0, { error: 'You seem to be offline. We will keep trying.', code: 'OFFLINE' });
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  };
  return {
    call,
    get hasSession() {
      return !!sessionKey;
    },
    setSession(key) {
      sessionKey = key;
      if (key) sessionStorage.setItem(`aib.session.${token}`, key);
      else sessionStorage.removeItem(`aib.session.${token}`);
    },
  };
}

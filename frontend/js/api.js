import { apiUrl, validateApiBase } from './config.js';
import { ApiError, cancelled } from './errors.js';

export function createTransport(base, { fetchImpl = globalThis.fetch, timeoutMs = 15000, location = globalThis.location } = {}) {
  base = validateApiBase(base, location);
  return async function request(path, { method = 'GET', body, token, signal } = {}) {
    const url = apiUrl(base, path);
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    if (signal?.aborted) throw cancelled();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetchImpl(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
      if (controller.signal.aborted) throw cancelled();
      if (response.redirected) throw new ApiError(0, 'UNEXPECTED_REDIRECT');
      if (response.status === 204) return null;
      let data;
      try { data = await response.json(); } catch { throw new ApiError(response.ok ? 0 : response.status, 'INVALID_RESPONSE'); }
      if (controller.signal.aborted) throw cancelled();
      if (!response.ok) {
        const e = data?.error;
        throw new ApiError(response.status, e?.code, Array.isArray(e?.details) ? e.details : [], e?.requestId, response.headers.get('Retry-After'));
      }
      return data;
    } catch (e) {
      if (signal?.aborted) throw cancelled();
      if (timedOut) throw new ApiError(0, 'TIMEOUT');
      if (e instanceof ApiError) throw e;
      throw new ApiError();
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  };
}

// Public reads whose responses carry `isOwn` for a signed-in caller (backend optional authentication).
const PERSONAL = [
  /^\/(villages|sources)(\?|$)/,
  /^\/villages\/[^/?]+(\?|$)/,
  /^\/villages\/[^/?]+\/(events|landmarks|heritage|economy|facilities|population-records)(\?|$)/,
  /^\/(events|landmarks|heritage|economy|facilities|population-records|sources)\/[^/?]+(\?|$)/,
];
export const isPersonalPath = path => PERSONAL.some(pattern => pattern.test(path));
// Reads the backend serves only behind strict authentication (change requests, users, geo candidates).
const PROTECTED_READ = [
  /^\/change-requests(\/[^/?]+)?(\?|$)/,
  /^\/users(\/[^/?]+)?(\?|$)/,
  /^\/villages\/[^/?]+\/geo-candidates(\?|$)/,
];
export const isProtectedRead = path => PROTECTED_READ.some(pattern => pattern.test(path));
// Reads the expiry only to decide whether to refresh first; the server alone verifies tokens.
export function tokenExpiresSoon(token, now = Date.now(), marginMs = 30000) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return !Number.isFinite(payload.exp) || payload.exp * 1000 <= now + marginMs;
  } catch { return true; }
}

export function createApi(transport, session) {
  return async function api(path, options = {}) {
    const read = !options.method || options.method === 'GET';
    // Optional authentication never answers 401, so an expired token would silently lose ownership:
    // refresh first, and if that fails read anonymously (ownership absent, the UI fails closed).
    if (read && options.auth === undefined && options.personal !== false && isPersonalPath(path)) {
      let s = session.current();
      if (s?.accessToken && s.phase === 'ready' && tokenExpiresSoon(s.accessToken)) {
        try { await session.refresh(s); } catch { if (options.signal?.aborted) throw cancelled(); }
        s = session.current();
      }
      return transport(path, { ...options, token: s?.accessToken && s.phase === 'ready' ? s.accessToken : undefined });
    }
    const auth = options.auth ?? (read ? isProtectedRead(path) : !path.startsWith('/auth/'));
    const before = auth ? session.current() : null;
    if (auth && !before?.accessToken) throw new ApiError(401);
    try { return await transport(path, { ...options, token: auth ? before.accessToken : undefined }); }
    catch (e) {
      if (!auth || e.status !== 401 || options.signal?.aborted || options.retryAuth === false) throw e;
      await session.refresh(before);
      if (options.signal?.aborted) throw cancelled();
      const after = session.current();
      if (!after || after.id !== before.id) throw new ApiError(401, 'SESSION_CHANGED');
      // Only a definitive authentication rejection is retried, never an ambiguous mutation failure.
      return transport(path, { ...options, token: after.accessToken });
    }
  };
}

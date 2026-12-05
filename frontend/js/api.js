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

export function createApi(transport, session) {
  return async function api(path, options = {}) {
    const auth = options.auth ?? (options.method && options.method !== 'GET' && !path.startsWith('/auth/'));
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

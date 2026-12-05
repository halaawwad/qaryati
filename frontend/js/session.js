import { ApiError, cancelled } from './errors.js';
export const SESSION_KEY = 'qaryati.session.v2';
const LOCK = 'qaryati.session.refresh.v2';
const STATE_LOCK = 'qaryati.session.state.v2';
const valid = s => s && typeof s.id === 'string' && typeof s.accessToken === 'string' && typeof s.refreshToken === 'string';

// Storage is authoritative for lifecycle identity, not for authorization or user roles.
export function createSession({ storage, locks, transport, events, uuid = () => crypto.randomUUID() }) {
  let verified = null;
  let flight = null;
  let memory = null;
  let lifecycle = 0;
  const shared = Boolean(locks?.request);
  const listeners = new Set();
  function read() {
    if (!shared) return memory;
    try { const s = JSON.parse(storage.getItem(SESSION_KEY)); return valid(s) ? s : null; }
    catch { return null; }
  }
  function emit() { for (const fn of listeners) fn(); }
  function write(s) {
    if (!shared) { memory = s; emit(); return; }
    try { s ? storage.setItem(SESSION_KEY, JSON.stringify(s)) : storage.removeItem(SESSION_KEY); }
    catch { verified = null; throw new ApiError(0, 'STORAGE_UNAVAILABLE'); }
    emit();
  }
  // Every shared state transition is atomic with respect to login/logout in other tabs.
  // Keep this separate from the network-refresh lock so logout never waits for its HTTP request.
  async function withState(fn) {
    if (!shared) return fn();
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), 30000);
    try {
      return await locks.request(STATE_LOCK, { signal: waiting.signal }, () => { clearTimeout(timer); return fn(); });
    } catch (e) { if (waiting.signal.aborted) throw new ApiError(0, 'TIMEOUT'); throw e; }
    finally { clearTimeout(timer); }
  }
  function user() { const s = read(); return s && verified?.id === s.id ? verified.user : null; }
  function assertSame(id) { if (read()?.id !== id) throw new ApiError(401, 'SESSION_CHANGED'); }
  const changed = e => { if (shared && (e.key === SESSION_KEY || e.key === null)) { lifecycle++; if (verified?.id !== read()?.id) verified = null; emit(); } };
  events?.addEventListener('storage', changed);
  async function revoke(token) {
    try { await transport('/auth/logout', { method: 'POST', body: { refreshToken: token } }); } catch { /* Best effort; never retry ambiguous requests. */ }
  }
  async function refresh(before) {
    if (flight) return flight;
    flight = (async () => {
      if (!locks?.request) throw new ApiError(401, 'REAUTH_REQUIRED');
      // Web Locks provide mutual exclusion across same-origin cooperating tabs. No localStorage spinlock.
      const waiting = new AbortController();
      const timer = setTimeout(() => waiting.abort(), 30000);
      try { return await locks.request(LOCK, { signal: waiting.signal }, async () => {
        clearTimeout(timer);
        const s = await withState(() => {
          const current = read();
          if (!current || current.id !== before.id) throw new ApiError(401, 'SESSION_CHANGED');
          if (current.refreshToken !== before.refreshToken) return null;
          if (current.phase !== 'ready') throw new ApiError(401, 'REFRESH_UNCERTAIN');
          // Durable consumed/in-flight marker survives a crashed tab or a lost response.
          write({ ...current, phase: 'refreshing' });
          return current;
        });
        if (!s) return; // Another tab already rotated it.
        try {
          const tokens = await transport('/auth/refresh', { method: 'POST', body: { refreshToken: s.refreshToken } });
          if (!tokens?.accessToken || !tokens?.refreshToken) throw new ApiError(0, 'INVALID_RESPONSE');
          const committed = await withState(() => {
            if (read()?.id !== s.id) return false;
            write({ ...s, ...tokens, phase: 'ready' }); return true;
          });
          if (!committed) { await revoke(tokens.refreshToken); throw new ApiError(401, 'SESSION_CHANGED'); }
        } catch (e) {
          await withState(() => { if (read()?.id === s.id) {
            if (e.status === 401 || e.status === 403) { verified = null; write(null); }
            // Backend rate limiting runs before rotation: a received 429 is safe to try later.
            else if (e.status === 429) write({ ...s, phase: 'ready' });
            else { write({ ...s, phase: 'uncertain' }); throw new ApiError(e.status, 'REFRESH_UNCERTAIN', [], e.requestId); }
          } });
          throw e;
        }
      }); } catch (e) {
        if (waiting.signal.aborted) throw new ApiError(0, 'TIMEOUT');
        throw e;
      } finally { clearTimeout(timer); }
    })();
    try { await flight; } finally { flight = null; }
  }
  async function login(body, { signal } = {}) {
    lifecycle++;
    // A new attempt invalidates previous login/refresh completions in every tab.
    const id = uuid();
    await withState(() => {
      verified = null; write({ id, accessToken: '', refreshToken: '', phase: 'login' });
    });
    let result;
    try {
      result = await transport('/auth/login', { method: 'POST', body, signal });
      if (!result?.accessToken || !result?.refreshToken || !result?.user) throw new ApiError(0, 'INVALID_RESPONSE');
      await withState(() => {
        if (signal?.aborted) throw cancelled();
        assertSame(id);
        verified = { id, user: result.user };
        write({ id, accessToken: result.accessToken, refreshToken: result.refreshToken, phase: 'ready' });
      });
      return result.user;
    } catch (e) {
      if (result?.refreshToken) await revoke(result.refreshToken);
      await withState(() => { if (read()?.id === id) { verified = null; write(null); } });
      throw e;
    }
  }
  async function logout() {
    const operation = ++lifecycle;
    const s = await withState(() => { const previous = read(); verified = null; write(null); return previous; });
    if (s?.refreshToken) await revoke(s.refreshToken);
    return () => lifecycle === operation && read() === null;
  }
  async function restore(api) {
    const s = read();
    if (!s?.accessToken) return;
    try {
      const result = await api('/auth/me', { auth: true });
      await withState(() => { assertSame(s.id); verified = { id: s.id, user: result.user }; emit(); });
      return result.user;
    } catch (e) {
      await withState(() => {
        if (read()?.id === s.id && (e.status === 401 || e.status === 403) && !['REAUTH_REQUIRED', 'REFRESH_UNCERTAIN'].includes(e.code)) { verified = null; write(null); }
      });
      throw e;
    }
  }
  return { current: read, user, login, logout, refresh, restore,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dispose() { events?.removeEventListener('storage', changed); listeners.clear(); } };
}

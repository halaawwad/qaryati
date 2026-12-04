import { cancelled } from './errors.js';
export function createScope() {
  const controller = new AbortController();
  const cleanups = [];
  return { signal: controller.signal, active: () => !controller.signal.aborted,
    check() { if (controller.signal.aborted) throw cancelled(); },
    cleanup(fn) { cleanups.push(fn); },
    dispose() { controller.abort(); cleanups.splice(0).forEach(fn => fn()); } };
}
export function latestOnly() {
  let generation = 0;
  return { next() { const mine = ++generation; return () => mine === generation; } };
}
export function parseRoute(hash) {
  try {
    const [path, query = ''] = (hash.replace(/^#/, '') || '/').split('?');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    if (!parts.length) return { page: 'home' };
    if (parts[0] === 'village' && parts.length === 2) return { page:'village', slug:parts[1] };
    if (parts.length === 1 && ['villages','login','register','about'].includes(parts[0])) return { page:parts[0], params:new URLSearchParams(query) };
  } catch { /* Malformed escapes use the same safe not-found view. */ }
  return { page:'notFound' };
}

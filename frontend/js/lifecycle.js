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
    if (parts[0] === 'village' && parts[2] === 'content' && ['events','landmarks','heritage','economy','facilities'].includes(parts[3]) && (parts.length === 5 || (parts.length === 6 && parts[5] === 'edit' && parts[4] !== 'new'))) return {page:'content',params:{slug:parts[1],kind:parts[3],id:parts[4],edit:parts[5]==='edit',query:new URLSearchParams(query)}};
    if (!parts.length) return { page: 'home' };
    if (parts[0] === 'village' && parts.length === 4 && parts[2] === 'population' && parts[3] === 'new') return {page:'populationCreate',slug:parts[1]};
    if (parts[0] === 'admin' && parts.length === 2 && parts[1] === 'users') return {page:'adminUsers',params:new URLSearchParams(query)};
    if (parts[0] === 'admin' && parts.length === 3 && parts[1] === 'user') return {page:'adminUser',slug:parts[2]};
    if (parts[0] === 'village' && parts.length === 4 && parts[2] === 'name') return {page:'villageName',params:{slug:parts[1],nameId:parts[3]}};
    if (parts[0] === 'population' && parts.length === 2) return {page:'populationDetail',slug:parts[1]};
    if (parts[0] === 'change-request' && parts.length === 2) return {page:'changeRequestDetail',slug:parts[1]};
    if (parts.length === 2 && parts[1] === 'new' && ['sources','villages'].includes(parts[0])) return {page:parts[0] === 'sources' ? 'sourceCreate' : 'villageCreate'};
    if (parts[0] === 'source' && parts.length === 2) return {page:'sourceDetail',slug:parts[1]};
    if (parts[0] === 'source' && parts.length === 3 && parts[2] === 'edit') return {page:'sourceEdit',slug:parts[1]};
    if (parts[0] === 'village' && parts.length === 3 && ['edit','names','geo'].includes(parts[2])) return {page:{edit:'villageEdit',names:'villageNames',geo:'villageGeo'}[parts[2]],slug:parts[1]};
    if (parts[0] === 'village' && parts.length === 2) return { page:'village', slug:parts[1] };
    if (parts.length === 1 && ['villages','sources','login','register','about','change-requests','review','my-records'].includes(parts[0])) return { page:parts[0], params:new URLSearchParams(query) };
  } catch { /* Malformed escapes use the same safe not-found view. */ }
  return { page:'notFound' };
}

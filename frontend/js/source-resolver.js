// Route-local cache, request budget and concurrency bound. Unresolved references
// remain navigable; do not fetch an entire source catalogue or infer provenance.
export function createSourceResolver({ root, scope, request, budget = 40, concurrency = 4 }) {
  const cache = new Map(), queue = [];
  let active = 0;
  const pump = () => {
    while (scope.active() && active < concurrency && queue.length) {
      const { id, resolve } = queue.shift(); active++;
      Promise.resolve().then(() => request('/sources/' + encodeURIComponent(id), { signal: scope.signal }))
        .then(r => resolve({ title: r.data.title })).catch(e => resolve({ missing: e.status === 404 }))
        .finally(() => { active--; pump(); });
    }
  };
  const lookup = id => {
    if (cache.has(id)) return cache.get(id);
    if (cache.size >= budget) return Promise.resolve(null);
    const result = new Promise(resolve => queue.push({ id, resolve }));
    cache.set(id, result); pump(); return result;
  };
  const hydrate = async () => {
    if (!scope.active()) return;
    for (const node of root.querySelectorAll('[data-source-known-id]')) {
      if (node.dataset.sourceKnownId && !cache.has(node.dataset.sourceKnownId) && cache.size < budget)
        cache.set(node.dataset.sourceKnownId, Promise.resolve({title:node.textContent}));
    }
    await Promise.all([...root.querySelectorAll('[data-source-id]')].map(async node => {
      const result = await lookup(node.dataset.sourceId);
      if (!scope.active() || !node.isConnected || !result) return;
      const label = result.title ?? (result.missing ? 'المصدر محذوف أو غير متاح' : 'تعذّر تحميل عنوان المصدر؛ عرض التفاصيل');
      if (node.textContent !== label) node.textContent = label;
    }));
  };
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(hydrate) : null;
  observer?.observe(root, { childList: true, subtree: true });
  scope.cleanup(() => { observer?.disconnect(); queue.splice(0).forEach(item => item.resolve(null)); cache.clear(); });
  return { hydrate };
}

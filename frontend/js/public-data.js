import { esc, num, errorBox } from './render.js';
import { latestOnly } from './lifecycle.js';

export const sourceReference = source => source == null
  ? '<span class="muted">المصدر غير متاح</span>'
  : `<span class="muted">المصدر: <a href="#/source/${encodeURIComponent(source.id ?? source)}" ${source.title ? `data-source-known-id="${esc(source.id)}"` : `data-source-id="${esc(source.id ?? source)}"`}>${esc(source.title ?? 'عرض المصدر')}</a></span>`;

// One request per explicit page action; replace rows rather than accumulating them.
export function pagedPanel({ box, scope, request, path, render, page = 1, onPage = () => {}, visible = () => true }) {
  const latest = latestOnly();
  const load = async (next = page) => {
    if (!scope.active() || !visible()) return;
    page = Number.isSafeInteger(next) && next > 0 && (next - 1) * 20 <= 2147483647 ? next : 1;
    box.onclick = null;
    const current = latest.next();
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = '<p role="status">جارٍ التحميل…</p>';
    try {
      const url = new URL(path, 'http://local.invalid');
      url.searchParams.set('page', String(page)); url.searchParams.set('limit', '20');
      let result, meta;
      // At most one corrective GET if the URL page exceeds the current dataset.
      for (let attempt = 0; attempt < 2; attempt++) {
        url.searchParams.set('page', String(page));
        result = await request(url.pathname + url.search);
        if (!scope.active() || !current() || !visible()) return;
        meta = result.meta;
        if (!meta || !Number.isSafeInteger(meta.page) || meta.page < 1 || !Number.isSafeInteger(meta.totalPages) || meta.totalPages < 0) throw new Error('بيانات الصفحات غير متاحة');
        if (meta.totalPages === 0) {
          page = 1; onPage(page);
          box.innerHTML = '<p class="empty">لا توجد سجلات.</p>';
          return;
        }
        if (meta.page <= meta.totalPages) break;
        page = meta.totalPages;
        if (attempt === 1) throw new Error('تغيّرت الصفحات أثناء التحميل. أعد المحاولة.');
      }
      const seen = new Set();
      const rows = result.data.filter(row => { if (seen.has(row.id)) return false; seen.add(row.id); return true; });
      box.innerHTML = (rows.length ? render(rows) : '<p class="empty">لا توجد سجلات.</p>') + `<nav class="pager" aria-label="صفحات السجلات">
        <button class="btn btn--ghost btn--sm" type="button" data-step="-1" ${meta.hasPrevPage ? '' : 'disabled'}>السابق</button>
        <span>صفحة ${num(meta.page)} من ${num(meta.totalPages)} · ${num(meta.total)} سجل</span>
        <button class="btn btn--ghost btn--sm" type="button" data-step="1" ${meta.hasNextPage ? '' : 'disabled'}>التالي</button></nav>`;
      page = meta.page; onPage(page);
      box.onclick = e => {
        const button = e.target.closest('[data-step]');
        if (!button || button.disabled) return;
        const step = Number(button.dataset.step);
        if ((step === 1 && meta.hasNextPage) || (step === -1 && meta.hasPrevPage)) load(page + step);
      };
    } catch (error) {
      if (!scope.active() || !current() || !visible()) return;
      box.innerHTML = errorBox(error) + '<button class="btn btn--ghost btn--sm" type="button" data-retry>إعادة المحاولة</button>';
      box.onclick = e => { if (e.target.closest('[data-retry]')) load(page); };
    } finally {
      if (scope.active() && current() && visible()) box.setAttribute('aria-busy', 'false');
    }
  };
  scope.cleanup(() => { box.onclick = null; });
  return { load };
}

export function loadPanel(box, scope, fetchData, render) {
  const load = async () => {
    box.onclick = null;
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = '<p role="status">جارٍ التحميل…</p>';
    try {
      const result = await fetchData();
      if (scope.active()) box.innerHTML = render(result);
    } catch (error) {
      if (scope.active()) {
        box.innerHTML = errorBox(error) + '<button class="btn btn--ghost btn--sm" type="button" data-retry>إعادة المحاولة</button>';
        box.onclick = e => { if (e.target.closest('[data-retry]')) load(); };
      }
    } finally { if (scope.active()) box.setAttribute('aria-busy', 'false'); }
  };
  scope.cleanup(() => { box.onclick = null; });
  return load();
}

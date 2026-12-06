import { esc, num, errorBox } from './render.js';
import { L } from './presentation.js';
import { latestOnly } from './lifecycle.js';
import { t } from './i18n.js';

// The select itself is excluded from page translation (its options are stored titles), so its blank option is translated here.
const blankLabel = required => t(required ? 'اختيار مصدر' : 'دون مصدر');

const option = source => `<option value="${esc(source.id)}">${esc(source.title)}${source.sourceType ? ' · ' + esc(L(source.sourceType)) : ''}${source.verificationStatus ? ' · ' + esc(L(source.verificationStatus)) : ''}</option>`;
export function sourceSelectorMarkup(name, label, selected = null, required = false) {
  return `<div class="field source-selector"><label for="field-${name}">${esc(label)}</label>
    <select class="input" id="field-${name}" name="${name}"><option value="">${blankLabel(required)}</option>${selected ? option(selected) : ''}</select>
    <div class="item__actions"><button type="button" class="btn btn--ghost btn--sm" id="source-browse-${name}">استعراض المصادر</button>
    <button type="button" class="btn btn--ghost btn--sm" id="source-prev-${name}" disabled>السابق</button>
    <button type="button" class="btn btn--ghost btn--sm" id="source-next-${name}" disabled>التالي</button></div>
    <div id="source-status-${name}" role="status" aria-live="polite">${required ? 'المصدر مطلوب عند الإضافة أو الاستبدال.' : 'اختياري.'} استعرضي صفحة من المصادر لاختيار عنوان؛ لا يجري تحميل الدليل كاملاً.</div></div>`;
}

// One bounded page per explicit action, no unsupported search or catalogue prefetch.
export function bindSourceSelector({ root, scope, request, name, selected = null, required = false }) {
  const node = prefix => root.querySelector('#' + prefix + name);
  const select = node('field-'), browse = node('source-browse-'), prev = node('source-prev-'), next = node('source-next-'), status = node('source-status-');
  let choice = selected, rows = [], meta = null, page = 1;
  const latest = latestOnly();
  const captureChoice = () => { choice = select.value ? rows.find(row => row.id === select.value) ?? (choice?.id === select.value ? choice : null) : null; };
  select.value = selected?.id ?? '';
  select.addEventListener('change', captureChoice, { signal: scope.signal });
  const load = async (requested = page) => {
    if (!scope.active()) return;
    page = requested; const current = latest.next();
    browse.disabled = prev.disabled = next.disabled = true;
    status.setAttribute('aria-busy','true'); status.innerHTML = 'جارٍ تحميل المصادر…';
    try {
      const result = await request(`/sources?page=${page}&limit=20`, { signal: scope.signal });
      if (!scope.active() || !current()) return;
      const m = result.meta;
      if (!Array.isArray(result.data) || !m || !Number.isSafeInteger(m.page) || !Number.isSafeInteger(m.totalPages)) throw new Error('بيانات الصفحات غير متاحة.');
      captureChoice();
      const seen = new Set(); rows = result.data.filter(row => !seen.has(row.id) && seen.add(row.id)); meta = m; page = m.page;
      // Keep the current selection even if it is not on this page (or is now deleted).
      const options = choice ? [choice, ...rows.filter(row => row.id !== choice.id)] : rows;
      select.innerHTML = '<option value="">' + blankLabel(required) + '</option>' + options.map(option).join('');
      select.value = choice?.id ?? '';
      status.innerHTML = rows.length ? `صفحة ${num(m.page)} من ${num(m.totalPages)} · ${num(m.total)} مصدر` : 'لا توجد مصادر في هذه الصفحة. الاختيار الحالي محفوظ.';
      browse.textContent = 'تحديث هذه الصفحة';
      prev.disabled = !m.hasPrevPage; next.disabled = !m.hasNextPage;
    } catch (error) {
      if (!scope.active() || !current()) return;
      status.innerHTML = errorBox(error); browse.textContent = 'إعادة تحميل المصادر';
      // Selection remains usable on failure; no automatic retry.
    } finally {
      if (scope.active() && current()) { browse.disabled = false; status.setAttribute('aria-busy','false'); }
    }
  };
  browse.addEventListener('click', () => load(), { signal: scope.signal });
  prev.addEventListener('click', () => { if (!prev.disabled && meta?.hasPrevPage) return load(page-1); }, { signal: scope.signal });
  next.addEventListener('click', () => { if (!next.disabled && meta?.hasNextPage) return load(page+1); }, { signal: scope.signal });
  return { load };
}

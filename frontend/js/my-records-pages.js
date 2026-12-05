import { esc, num, errorBox } from './render.js';
import { statusBadge, L, MODULES } from './presentation.js';
import { canContribute, canEdit } from './permissions.js';
import { pagedPanel } from './public-data.js';
import { contentHref } from './content-pages.js';
import { canEditPopulation } from './population-pages.js';
import { moduleTitle } from './review-pages.js';
import { isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr } from './i18n.js';

const STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'];
// createdByMe=true is resolved by the server from the verified token only; no creator id is ever sent.
export const myRecordsPath = (key, { status, villageId } = {}) => {
  const q = new URLSearchParams({ createdByMe: 'true' });
  if (key === 'population') q.set('includeAll', 'true');
  if (status) q.set('verificationStatus', status);
  const base = key === 'villages' ? '/villages' : key === 'sources' ? '/sources'
    : `/villages/${encodeURIComponent(villageId)}/${key === 'population' ? 'population-records' : key}`;
  return `${base}?${q}`;
};

export function createMyRecordsPages({ root, scope, request, session }) {
  const { node, api, current, layout } = createPageKit({ root, scope, request, session });
  // Strict authentication: an expired token is refreshed once; without a session the request is never sent.
  const authed = path => api(path, { auth: true });
  // A hint only: list items may omit version (villages), and each edit page re-reads the record and re-checks.
  const editable = (kind, r) => kind === 'population' ? canEditPopulation(session.user(), r) : canEdit(session.user(), r, kind);
  const editHint = (kind, r, href) => editable(kind, r)
    ? `<a class="btn btn--sm" href="${esc(href)}">${tr('تعديل', 'Edit')}</a>`
    : `<span class="muted">${r.verificationStatus === 'PENDING' ? tr('غير قابل للتعديل من حسابك حالياً', 'Not editable from your account right now') : tr('تمت مراجعته؛ لا يُعدَّل مباشرة', 'Reviewed; not edited directly')}</span>`;
  const row = (title, href, r, kind, editHref) => `<article class="item"><a class="item__title" href="${esc(href)}" data-user-content>${esc(title ?? '—')}</a>
    <span class="item__meta">${statusBadge(r.verificationStatus)}</span><span class="item__actions">${editHint(kind, r, editHref)}</span></article>`;

  function list(box, key, status, village) {
    const module = MODULES.find(m => m.key === key);
    const render = rows => `<div class="items">${rows.map(r => {
      if (key === 'villages') return row(r.nameAr, `#/village/${encodeURIComponent(r.slug)}`, r, 'villages', `#/village/${encodeURIComponent(r.slug)}/edit`);
      if (key === 'sources') return row(r.title, `#/source/${encodeURIComponent(r.id)}`, r, 'sources', `#/source/${encodeURIComponent(r.id)}/edit`);
      if (key === 'population') { const href = `#/population/${encodeURIComponent(r.id)}`; return row(`${r.referenceYear}: ${num(r.population)}`, href, r, 'population', href); }
      return row(module.name(r), contentHref(village.slug, key, r.id), r, key, contentHref(village.slug, key, r.id, new URLSearchParams(), true));
    }).join('')}</div>`;
    return pagedPanel({ box, scope, request: authed, path: myRecordsPath(key, { status, villageId: village?.id }), render }).load();
  }

  // Alternate names have no list endpoint: they are embedded in the village detail, which marks isOwn.
  function names(box, village, status) {
    const own = (village.names || []).filter(n => n.isOwn === true && (!status || n.verificationStatus === status));
    box.innerHTML = own.length ? `<div class="items">${own.map(n => { const href = `#/village/${encodeURIComponent(village.slug)}/name/${encodeURIComponent(n.id)}`; return row(n.name, href, n, 'names', href); }).join('')}</div>`
      : (village.names || []).some(n => typeof n.isOwn !== 'boolean') && village.names.length
        ? `<p class="error">${tr('تعذّر تأكيد ملكية الأسماء. أعيدي تحميل الصفحة أو سجّلي الدخول مجدداً.', 'Name ownership could not be confirmed. Reload the page or sign in again.')}</p>`
        : `<p class="empty">${tr('لا توجد أسماء أضفتِها لهذه القرية.', 'You have not added names to this village.')}</p>`;
  }

  async function villageRecords(key, status) {
    const box = node('myVillage');
    let village;
    try { village = (await authed('/villages/' + encodeURIComponent(key))).data; }
    catch (error) {
      if (!current() || isCancelled(error)) return;
      box.innerHTML = error.status === 404 ? `<p class="empty">${tr('لا توجد قرية بهذا الرابط المختصر. انسخيه من رابط صفحة القرية أو من قائمة قراك أعلاه.', 'No village has this slug. Copy it from the village page link or from your villages above.')}</p>` : errorBox(error);
      return;
    }
    if (!current()) return;
    const keys = [...MODULES.map(m => m.key), 'population'];
    box.innerHTML = `<h2>${tr('سجلاتك في', 'Your records in')} <span data-user-content>${esc(village.nameAr)}</span></h2>
      <h3>${esc(moduleTitle('names'))}</h3><div id="my-names"></div>
      ${keys.map(k => `<h3>${esc(moduleTitle(k))}</h3><div id="my-${k}"></div>`).join('')}`;
    names(node('my-names'), village, status);
    await Promise.all(keys.map(k => list(node(`my-${k}`), k, status, village)));
  }

  async function myRecords(params = new URLSearchParams()) {
    const user = session.user();
    if (!canContribute(user) || !session.current?.()?.accessToken) return layout(tr('سجلاتي', 'My records'), `<p>${tr('هذه الصفحة للمساهمين المسجّلين.', 'This page is for signed-in contributors.')}</p><a href="#/login">${tr('تسجيل الدخول', 'Sign in')}</a>`);
    const status = STATUSES.includes(params.get('status')) ? params.get('status') : '';
    const villageKey = (params.get('village') ?? '').trim().slice(0, 100);
    layout(tr('سجلاتي', 'My records'), `<p class="muted">${tr('السجلات التي أنشأتِها بحسابك. يحدّد الخادم الملكية من جلستك فقط. يمكن للمحرّر تعديل سجلاته قيد المراجعة؛ أما السجلات الموثّقة أو المرفوضة فتتبع قواعد كل قسم.', 'Records you created with your account. The server determines ownership from your session only. Editors can edit their own pending records; verified or rejected records follow each section\'s rules.')}</p>
      <form class="filters" id="myFilters">
        <label>${tr('الحالة', 'Status')}<select class="input" name="status"><option value="">${tr('كل الحالات', 'All statuses')}</option>${STATUSES.map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${esc(L(s))}</option>`).join('')}</select></label>
        <label>${tr('سجلات قرية (الرابط المختصر، اختياري)', 'Records in a village (slug, optional)')}<input class="input" name="village" maxlength="100" value="${esc(villageKey)}"></label>
        <button type="submit" class="btn">${tr('عرض', 'Show')}</button></form>
      <p class="muted">${tr('لا يوفّر الخادم قائمة عامة لسجلاتك عبر كل القرى للأحداث والمعالم والتراث والاقتصاد والمرافق والسكان والأسماء؛ اختاري قرية لعرضها.', 'The server has no cross-village list of your events, landmarks, heritage, economy, facilities, population or names; choose a village to show them.')}</p>
      <h2>${esc(moduleTitle('villages'))}</h2><div id="my-villages"></div>
      <h2>${esc(moduleTitle('sources'))}</h2><div id="my-sources"></div>
      <div id="myVillage"></div>`);
    const form = node('myFilters');
    form.addEventListener('submit', event => { event.preventDefault(); if (!current()) return;
      const q = new URLSearchParams();
      for (const key of ['status', 'village']) { const v = form.elements.namedItem(key).value.trim(); if (v) q.set(key, v); }
      location.hash = '#/my-records' + (q.toString() ? '?' + q : '');
    }, { signal: scope.signal });
    const loads = [list(node('my-villages'), 'villages', status), list(node('my-sources'), 'sources', status)];
    if (villageKey) loads.push(villageRecords(villageKey, status));
    await Promise.all(loads);
  }

  return { myRecords };
}

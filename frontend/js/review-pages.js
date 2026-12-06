import { esc, num, errorBox } from './render.js';
import { statusBadge, L, MODULES } from './presentation.js';
import { canReview, canContribute, canManageVillage, canModerate } from './permissions.js';
import { pagedPanel, sourceReference } from './public-data.js';
import { createSourceResolver } from './source-resolver.js';
import { contentHref } from './content-pages.js';
import { renderCoverage } from './coverage-view.js';
import { isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr } from './i18n.js';

const STATUSES = ['PENDING','REJECTED','VERIFIED'];
const TITLES_EN = { villages:'Villages', sources:'Sources', landmarks:'Landmarks', heritage:'Heritage', economy:'Economy & agriculture', facilities:'Facilities', events:'Historical events', population:'Population', names:'Alternative names' };
// Moderation request bodies differ per module; they are taken from the backend schemas.
export const REVIEW_MODULES = {
  villages: { title:'القرى', path:'/villages', body:r=>({version:r.version}), name:r=>r.nameAr, href:r=>`#/village/${encodeURIComponent(r.slug)}`, global:true },
  sources: { title:'المصادر', path:'/sources', body:r=>({expectedVersion:r.version}), name:r=>r.title, href:r=>`#/source/${encodeURIComponent(r.id)}`, global:true },
  ...Object.fromEntries(MODULES.map(m=>[m.key,{ title:m.title, path:'/'+m.key, body:r=>({version:r.version}), name:m.name, kind:m.key }])),
  population: { title:'السكان', path:'/population-records', body:r=>({expectedVersion:r.version}), name:r=>`${r.referenceYear}: ${num(r.population)}`, href:r=>`#/population/${encodeURIComponent(r.id)}` },
  names: { title:'الأسماء البديلة', embedded:true, body:r=>({version:r.version}), name:r=>r.name },
};
export const moduleTitle = key => tr(REVIEW_MODULES[key].title, TITLES_EN[key]);
export const reviewListPath = (key, status, villageId, needsReview = false, limit) => {
  const q = new URLSearchParams();
  if (key === 'population') { q.set('includeAll','true'); if (needsReview) q.set('needsReview','true'); }
  if (status) q.set('verificationStatus', status);
  if (limit) q.set('limit', String(limit));
  return (REVIEW_MODULES[key].global ? REVIEW_MODULES[key].path : `/villages/${encodeURIComponent(villageId)}/${key === 'population' ? 'population-records' : key}`) + '?' + q;
};
const writable = r => Number.isSafeInteger(r?.version) && r.version > 0 && r.version < 2147483647;
// Bounded worker pool; stops scheduling once the route ends or a task asks to stop.
export async function runBounded(items, limit, task, active = () => true) {
  let index = 0, stop = false;
  const worker = async () => { while (!stop && active() && index < items.length) { const item = items[index++]; if ((await task(item)) === false) stop = true; } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return !stop;
}
export const SCAN_BATCH = 5, SCAN_CONCURRENCY = 4;

export function createReviewPages({ root, scope, request, session }) {
  const { node, api, current, layout } = createPageKit({ root, scope, request, session });
  const busy = new Set(), locked = new Set();
  const lockedNote = () => `<span class="error">${tr('تعذّر تأكيد النتيجة أو تغيّر السجل. حدّثي القائمة قبل أي إجراء.', 'The outcome could not be confirmed or the record changed. Refresh the list before any action.')}</span>`;
  const actionButtons = (key, r, actions) => actions.map(a => `<button type="button" class="btn btn--sm ${a === 'verify' ? 'btn--ok' : 'btn--bad'}" ${busy.has(`${key}/${r.id}`) ? 'disabled' : ''} data-review-id="${esc(r.id)}" data-review-key="${key}" data-review-act="${a}" data-review-version="${r.version}">${a === 'verify' ? tr('توثيق', 'Verify') : tr('رفض', 'Reject')}</button>`).join('');

  // One write per row, then a fresh read; conflicts and ambiguous outcomes lock the row.
  function bindRowActions(box, key, path, after) {
    box.addEventListener('click', async event => {
      const b = event.target.closest?.('[data-review-act]');
      if (!b || !current() || !canReview(session.user())) return;
      const id = `${key}/${b.dataset.reviewId}`;
      if (busy.has(id) || locked.has(id)) return;
      busy.add(id); b.disabled = true;
      try {
        await api(`${path(b.dataset.reviewId)}/${b.dataset.reviewAct}`, { method:'POST', body: REVIEW_MODULES[key].body({ version: Number(b.dataset.reviewVersion) }) });
      } catch (error) {
        if (!current() || isCancelled(error)) return;
        if (!error.status || error.status >= 500 || error.status === 408 || error.status === 409 || error.code === 'TIMEOUT') locked.add(id);
        node('reviewMsg').innerHTML = errorBox(error);
      } finally { busy.delete(id); }
      if (current()) await after();
    }, { signal: scope.signal });
  }

  function moduleList(box, key, status, village, needsReview = false) {
    const config = REVIEW_MODULES[key];
    const panel = pagedPanel({ box, scope, request: api, path: reviewListPath(key, status, village?.id, needsReview),
      render: rows => `<div class="items">${rows.map(r => {
        const href = config.href ? config.href(r) : contentHref(village.slug, config.kind, r.id);
        const actions = writable(r) && !locked.has(`${key}/${r.id}`) ? ['verify','reject'].filter(a => a === 'verify'
          ? r.verificationStatus !== 'VERIFIED' || (key === 'population' && r.needsReview) : r.verificationStatus !== 'REJECTED') : [];
        return `<article class="item"><a class="item__title" href="${esc(href)}">${esc(config.name(r) ?? '—')}</a>
          <span class="item__meta">${statusBadge(r.verificationStatus)}${r.needsReview ? `<span class="badge badge--PENDING">${tr('قيمة غير معتادة', 'Unusual value')}</span>` : ''}</span>
          ${'sourceId' in r ? sourceReference(r.sourceId) : ''}
          <span class="item__actions">${actionButtons(key, r, actions)}${locked.has(`${key}/${r.id}`) ? lockedNote() : ''}</span></article>`;
      }).join('')}</div>` });
    bindRowActions(box, key, id => `${config.path}/${encodeURIComponent(id)}`, () => panel.load());
    return panel.load();
  }

  // Names are embedded in the village detail (not paginated); filtered client-side by status.
  function namesList(box, village, status) {
    const render = v => {
      const rows = (v.names || []).filter(n => n.verificationStatus === status);
      box.innerHTML = rows.length ? `<div class="items">${rows.map(n => {
        const actions = !locked.has(`names/${n.id}`) ? ['verify','reject'].filter(a => canModerate(session.user(), n, a)) : [];
        return `<article class="item"><a class="item__title" href="#/village/${encodeURIComponent(v.slug)}/name/${encodeURIComponent(n.id)}">${esc(n.name)}</a>
          <span class="item__meta">${n.verificationStatus ? statusBadge(n.verificationStatus) : `<span class="badge">${tr('الحالة غير متاحة', 'Status unavailable')}</span>`}<span>${esc(L(n.nameType))}</span></span>
          <span class="item__actions">${actionButtons('names', n, actions)}${locked.has(`names/${n.id}`) ? lockedNote() : ''}</span></article>`;
      }).join('')}</div>` : `<p class="empty">${tr('لا توجد أسماء بهذه الحالة.', 'No names with this status.')}</p>`;
    };
    const reloadNames = async () => {
      try { const fresh = (await api('/villages/' + encodeURIComponent(village.id))).data; if (current()) render(fresh); }
      catch (error) { if (current() && !isCancelled(error)) box.innerHTML = errorBox(error); }
    };
    bindRowActions(box, 'names', id => `/villages/${encodeURIComponent(village.id)}/names/${encodeURIComponent(id)}`, reloadNames);
    render(village);
  }

  async function review(params = new URLSearchParams()) {
    const user = session.user();
    if (!canReview(user)) return layout(tr('مساحة المراجعة', 'Review workspace'), `<p>${tr('هذه الصفحة للمراجعين والمديرين.', 'This page is for reviewers and admins.')}</p><a href="#/login">${tr('تسجيل الدخول', 'Sign in')}</a>`);
    const status = STATUSES.includes(params.get('status')) ? params.get('status') : 'PENDING';
    const modules = Object.keys(REVIEW_MODULES).filter(k => !REVIEW_MODULES[k].global);
    const module = modules.includes(params.get('module')) ? params.get('module') : '';
    const villageKey = (params.get('village') ?? '').trim().slice(0, 100);
    layout(tr('مساحة المراجعة', 'Review workspace'), `<p class="muted">${tr('لا يوفّر الخادم طابوراً عاماً للأحداث والمعالم والتراث والاقتصاد والمرافق والسكان والأسماء. القرى والمصادر تُعرض عبر جميع القرى؛ وبقية الأقسام تُعرض لقرية مختارة، أو عبر مسح تدريجي للقرى على دفعات صغيرة تطلبينها صراحة.', 'The server has no global queue for events, landmarks, heritage, economy, facilities, population or names. Villages and sources are listed across all villages; the other sections are listed for a chosen village, or through a progressive scan of villages in small batches that you request explicitly.')}</p>
      <form class="filters" id="reviewFilters">
        <label>${tr('الحالة', 'Status')}<select class="input" name="status">${STATUSES.map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${esc(L(s))}</option>`).join('')}</select></label>
        <label>${tr('القسم', 'Section')}<select class="input" name="module"><option value="">${tr('كل الأقسام', 'All sections')}</option>${modules.map(k => `<option value="${k}" ${k === module ? 'selected' : ''}>${esc(moduleTitle(k))}</option>`).join('')}</select></label>
        <label>${tr('القرية (اسم أو رابط مختصر، اختياري)', 'Village (name or slug, optional)')}<input class="input" name="village" maxlength="100" value="${esc(villageKey)}"></label>
        <button type="submit" class="btn">${tr('عرض', 'Show')}</button></form>
      <div id="reviewMsg" role="status"></div>
      <h2>${esc(moduleTitle('villages'))} — ${esc(L(status))}</h2><div id="q-villages"></div>
      <h2>${esc(moduleTitle('sources'))} — ${esc(L(status))}</h2><div id="q-sources"></div>
      <div id="villageQueue">${villageKey ? `<p role="status">${tr('جارٍ البحث عن القرية…', 'Looking up the village…')}</p>` : ''}</div>`);
    createSourceResolver({ root, scope, request: api });
    const form = node('reviewFilters');
    form.addEventListener('submit', event => { event.preventDefault(); if (!current()) return;
      const q = new URLSearchParams({ status: form.elements.namedItem('status').value });
      for (const key of ['module','village']) { const v = form.elements.namedItem(key).value.trim(); if (v) q.set(key, v); }
      location.hash = '#/review?' + q;
    }, { signal: scope.signal });
    const loads = [moduleList(node('q-villages'), 'villages', status), moduleList(node('q-sources'), 'sources', status)];
    if (villageKey) loads.push(villageQueue(villageKey, status, module, modules));
    else crossVillageScan(status, module ? [module] : modules);
    await Promise.all(loads);
  }

  // Progressive cross-village discovery: per explicit click, one page of SCAN_BATCH villages,
  // one count request (limit=1) per section per village, at most SCAN_CONCURRENCY in flight.
  function crossVillageScan(status, keys) {
    const box = node('villageQueue');
    let page = 0, totalPages = null, totalVillages = null, scanned = 0, found = 0, running = false;
    const results = [];
    box.innerHTML = `<h2>${tr('مسح القرى', 'Village scan')} — ${esc(L(status))}</h2>
      <p class="muted">${tr(`كل دفعة تفحص ${num(SCAN_BATCH)} قرى بطلب عدّ واحد لكل قسم. النتائج جزئية حتى يكتمل المسح.`, `Each batch checks ${num(SCAN_BATCH)} villages with one count request per section. Results are partial until the scan completes.`)}</p>
      <p id="scanProgress" role="status" aria-live="polite">${tr('لم يبدأ المسح.', 'The scan has not started.')}</p>
      <button type="button" class="btn" id="scanNext">${tr('فحص الدفعة التالية', 'Scan next batch')}</button>
      <div id="scanResults"></div>`;
    const progress = (extra = '') => {
      const complete = totalPages !== null && page >= totalPages;
      node('scanProgress').textContent = (totalVillages === null ? '' : tr(`فُحصت ${num(scanned)} من ${num(totalVillages)} قرية · ${num(found)} قرية فيها سجلات بهذه الحالة. `, `Scanned ${num(scanned)} of ${num(totalVillages)} villages · ${num(found)} with records in this status. `))
        + (complete ? tr('اكتمل المسح.', 'Scan complete.') : tr('النتائج جزئية.', 'Results are partial.')) + (extra ? ' ' + extra : '');
      node('scanNext').disabled = running || complete;
    };
    const paint = () => {
      node('scanResults').innerHTML = results.length ? `<div class="table-scroll"><table><caption>${tr('القرى التي فيها سجلات', 'Villages with records')}</caption><thead><tr><th>${tr('القرية', 'Village')}</th>${keys.map(k => `<th>${esc(moduleTitle(k))}</th>`).join('')}</tr></thead><tbody>${results.map(r => `<tr><th scope="row"><a href="#/review?${new URLSearchParams({ status, village: r.village.slug })}">${esc(r.village.nameAr)}</a></th>${keys.map(k => `<td>${r.counts[k] == null ? '<span class="error">!</span>' : r.counts[k] ? `<a href="#/review?${new URLSearchParams({ status, module: k, village: r.village.slug })}">${num(r.counts[k])}</a>` : num(0)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
    };
    node('scanNext').addEventListener('click', async () => {
      if (running || !current()) return;
      running = true; progress();
      let villages, stopped = '';
      try {
        const r = await api(`/villages?page=${page + 1}&limit=${SCAN_BATCH}&sort=nameAr&order=asc`, { personal: false });
        villages = r.data; totalPages = r.meta.totalPages; totalVillages = r.meta.total; page = r.meta.page;
      } catch (error) { if (current() && !isCancelled(error)) { running = false; node('scanProgress').innerHTML = errorBox(error); node('scanNext').disabled = false; } return; }
      const tasks = villages.flatMap(v => keys.map(k => ({ v, k })));
      const counts = new Map(villages.map(v => [v.id, {}]));
      await runBounded(tasks, SCAN_CONCURRENCY, async ({ v, k }) => {
        try {
          if (k === 'names') { const d = (await api('/villages/' + encodeURIComponent(v.id), { personal: false })).data; counts.get(v.id)[k] = (d.names || []).filter(n => n.verificationStatus === status).length; }
          else counts.get(v.id)[k] = (await api(reviewListPath(k, status, v.id, false, 1), { personal: false })).meta.total;
        } catch (error) {
          if (isCancelled(error)) return false;
          counts.get(v.id)[k] = null;
          if (error.status === 429) { stopped = tr('توقف المسح بسبب حد الطلبات؛ انتظري ثم تابعي.', 'Scan paused by the rate limit; wait, then continue.'); return false; }
        }
      }, current);
      if (!current()) return;
      if (stopped) { page -= 1; } // re-scan this batch later; nothing was written
      else {
        scanned += villages.length;
        for (const v of villages) { const c = counts.get(v.id); if (keys.some(k => c[k] == null || c[k] > 0)) { results.push({ village: v, counts: c }); if (keys.some(k => c[k] > 0)) found++; } }
      }
      running = false; paint(); progress(stopped);
    }, { signal: scope.signal });
  }

  async function villageQueue(key, status, module, modules) {
    const box = node('villageQueue');
    let village;
    try {
      try { village = (await api('/villages/' + encodeURIComponent(key))).data; }
      catch (error) {
        if (error.status !== 404) throw error;
        const found = await api('/villages?limit=10&search=' + encodeURIComponent(key));
        if (found.data.length !== 1) {
          if (!current()) return;
          box.innerHTML = found.data.length ? `<p>${tr('عدة قرى مطابقة؛ اختاري واحدة:', 'Several villages match; choose one:')}</p><ul>${found.data.map(v => `<li><a href="#/review?${new URLSearchParams({ status, ...(module ? { module } : {}), village: v.slug })}">${esc(v.nameAr)}</a></li>`).join('')}</ul>${found.meta?.total > found.data.length ? `<p class="muted">${tr(`تُعرض أول ${num(found.data.length)} من ${num(found.meta.total)} نتيجة؛ حدّدي البحث أكثر.`, `Showing the first ${num(found.data.length)} of ${num(found.meta.total)} results; narrow the search.`)}</p>` : ''}` : `<p class="empty">${tr('لا توجد قرية مطابقة.', 'No matching village.')}</p>`;
          return;
        }
        village = (await api('/villages/' + encodeURIComponent(found.data[0].id))).data;
      }
    } catch (error) { if (current() && !isCancelled(error)) box.innerHTML = errorBox(error); return; }
    if (!current()) return;
    const shown = module ? [module] : modules;
    box.innerHTML = `<h2>${tr('سجلات', 'Records of')} <span data-user-content>${esc(village.nameAr)}</span> — ${esc(L(status))}</h2><p><a href="#/village/${encodeURIComponent(village.slug)}">${tr('صفحة القرية', 'Village page')}</a> · <a href="#/review?status=${status}${module ? '&module=' + module : ''}">${tr('العودة إلى مسح القرى', 'Back to village scan')}</a></p>
      <div class="panel"><h3>${tr('اكتمال البيانات', 'Data completeness')}</h3><div id="reviewCoverage"></div></div>
      ${shown.map(k => `<h3>${esc(moduleTitle(k))}</h3><div id="q-${k}"></div>`).join('')}
      ${shown.includes('population') && status === 'VERIFIED' ? `<h3>${tr('سكان موثّقون بقيم غير معتادة', 'Verified population with unusual values')}</h3><div id="q-populationFlag"></div>` : ''}`;
    const work = shown.filter(k => k !== 'names').map(k => moduleList(node('q-' + k), k, status, village));
    if (shown.includes('names')) namesList(node('q-names'), village, status);
    if (node('q-populationFlag')) work.push(moduleList(node('q-populationFlag'), 'population', 'VERIFIED', village, true));
    work.push(api(`/villages/${encodeURIComponent(village.id)}/coverage`).then(r => { if (current()) node('reviewCoverage').innerHTML = renderCoverage(r.data, { slug: village.slug, canAdd: canContribute(session.user()), canEditVillage: canManageVillage(session.user(), village) }); })
      .catch(error => { if (current() && !isCancelled(error)) node('reviewCoverage').innerHTML = errorBox(error); }));
    await Promise.all(work);
  }

  return { review };
}

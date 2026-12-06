import { contentHref } from './content-pages.js';
import { mutationGate } from './management-actions.js';
import { createSourceResolver } from './source-resolver.js';
import { pagedPanel, loadPanel, sourceReference } from './public-data.js';
import { renderGrowth, renderPopulation } from './population-view.js';
import { renderCoverage } from './coverage-view.js';
import { mountMap } from './map-view.js';
import { installImageFallback } from './image-fallback.js';
import { PHOTOS, img, statusBadge, photoFor, MODULES, L } from './presentation.js';
import { esc, num, errorBox, toast } from './render.js';
import { canReview, canContribute, canModerate, canManageVillage } from './permissions.js';
import { bindForm } from './forms.js';
import { latestOnly } from './lifecycle.js';
import { isCancelled } from './errors.js';
import { tr, isEnglish } from './i18n.js';

// Stored names: English field in English mode when present, otherwise the stored Arabic name.
const gov = g => (isEnglish() && g?.nameEn) || g?.nameAr || '';

export function createPages({ root: $app, scope, request, session, reload }) {
  const pendingReviews = new Set(), lockedReviews = new Set();
  let villageGate;
  const detailRequests = latestOnly();
  if ($app) { installImageFallback($app, scope); createSourceResolver({ root: $app, scope, request }); }
  const document = { getElementById: id => $app.querySelector('#' + id),
    querySelectorAll: selector => $app.querySelectorAll(selector) };
  const api = async (path, options = {}) => {
    scope.check();
    const result = await request(path, { ...options, signal: scope.signal });
    scope.check(); return result;
  };
async function pageHome() {
  $app.innerHTML = `
    <section class="hero">
      ${img(PHOTOS.hero, 2000, 'hero__img')}
      <div class="wrap hero__body">
        <p class="kicker">ذاكرة الأرض والناس</p>
        <h1>قريتي</h1>
        <p>أسماء القرى الفلسطينية وتاريخها وسكانها ومعالمها وزرعها، مع المصادر المتاحة وحالة مراجعة كل سجل.</p>
        <form class="search" id="homeSearch" role="search">
          <input class="input" name="q" placeholder="ابحثي عن قرية: بيتا، بتير، جيوس…" aria-label="ابحث عن قرية">
          <button class="btn" type="submit">ابحث</button>
        </form>
      </div>
    </section>
    <div class="wrap"><div class="stats" id="stats">
      <div class="stat"><div class="stat__num" id="villageCount">…</div><div class="stat__label">قرية مسجّلة · جميع حالات المراجعة</div></div>
      <div class="stat"><div class="stat__num" id="govCount">…</div><div class="stat__label">محافظة</div></div>
      <div class="stat"><div class="stat__num" id="sourceCount">…</div><div class="stat__label">مصدر مسجّل · جميع حالات المراجعة</div></div>
      <div class="stat"><div class="stat__num" id="verifiedCount">…</div><div class="stat__label">قرية موثّقة</div></div>
    </div></div>
    <section class="section">
      <div class="wrap">
        <div class="section__head"><div><p class="kicker">من الشمال إلى الجنوب</p><h2>قرى من فلسطين</h2></div><a class="btn btn--ghost" href="#/villages">كل القرى</a></div>
        <div class="grid" id="featured"><div class="loading">جارٍ التحميل…</div></div>
      </div>
    </section>
    <section class="section section--paper">
      <div class="wrap">
        <div class="section__head"><div><p class="kicker">الأرض والناس</p><h2>موسم الزيتون، ذاكرة كل قرية</h2><p class="muted">صور توضيحية عامة</p></div></div>
        <div class="mosaic">
          ${['picking', 'harvest', 'plough', 'rows', 'net'].map((k) => `<figure>${img(PHOTOS[k], 900)}<figcaption>${esc(PHOTOS[k].alt)}</figcaption></figure>`).join('')}
        </div>
      </div>
    </section>
    <section class="section">
      <div class="wrap">
        <div class="section__head"><div><p class="kicker">التقسيم الإداري</p><h2>المحافظات</h2></div></div>
        <div class="chips" id="govs"></div>
      </div>
    </section>`;
  document.getElementById('homeSearch').addEventListener('submit', (e) => {
    e.preventDefault(); location.hash = '#/villages?search=' + encodeURIComponent(e.target.q.value.trim());
  }, { signal: scope.signal });
  const count = (id, path, value) => loadPanel(document.getElementById(id), scope, () => api(path), r => num(value(r)));
  await Promise.all([
    count('villageCount', '/villages?limit=1', r => r.meta.total),
    count('sourceCount', '/sources?limit=1', r => r.meta.total),
    count('verifiedCount', '/villages?limit=1&verificationStatus=VERIFIED', r => r.meta.total),
    count('govCount', '/governorates', r => r.data.length),
    loadPanel(document.getElementById('featured'), scope, () => api('/villages?limit=8&sort=nameAr&order=asc'), r => r.data.length ? r.data.map(villageCard).join('') : '<p>لا توجد قرى مسجّلة.</p>'),
    loadPanel(document.getElementById('govs'), scope, () => api('/governorates'), r => r.data.map(g => `<a class="chip" href="#/villages?governorateId=${esc(g.id)}"><span data-user-content>${esc(gov(g))}</span>${g.villagesCount != null ? ` · ${num(g.villagesCount)}` : ''}</a>`).join('') || '<p>لا توجد محافظات.</p>')
  ]);
}

function villageCard(v) {
  return `<a class="card" href="#/village/${encodeURIComponent(v.slug)}">
    ${img(photoFor(v.slug), 700, 'card__img')}
    <div class="card__body">
      <span class="muted">صورة توضيحية عامة، وليست توثيقاً للقرية</span><span class="card__title">${esc(v.nameAr)}</span>
      ${v.nameEn ? `<span class="card__en">${esc(v.nameEn)}</span>` : ''}
      <span class="muted" data-user-content>${esc(gov(v.governorate))}</span>
      <span>${statusBadge(v.verificationStatus)}</span>
    </div></a>`;
}

async function pageVillages(params) {
  const q = { page: params.get('page') || '1', search: params.get('search') || '', governorateId: params.get('governorateId') || '', sort: params.get('sort') || 'nameAr', order: params.get('order') || 'asc' };
  $app.innerHTML = `
    <section class="section"><div class="wrap">
      <div class="section__head"><div><p class="kicker">دليل القرى</p><h2>القرى</h2>${canContribute(session.user()) ? '<a class="btn btn--sm" href="#/villages/new">إضافة قرية</a>' : ''}</div><span class="muted" id="count"></span></div>
      <form class="filters" id="filters">
        <input class="input" aria-label="البحث عن قرية" maxlength="100" name="search" placeholder="بحث بالاسم العربي أو الإنجليزي أو الاسم البديل" value="${esc(q.search)}">
        <select class="input" aria-label="المحافظة" name="governorateId"><option value="">كل المحافظات</option></select>
        <select class="input" aria-label="ترتيب القرى" name="sort">
          <option value="nameAr:asc">الاسم (أ ← ي)</option><option value="nameAr:desc">الاسم (ي ← أ)</option>
          <option value="elevationM:desc">الأعلى ارتفاعاً</option><option value="createdAt:desc">الأحدث إضافة</option>
        </select>
      </form>
      <div id="filterError"></div><details class="panel map-panel" id="directoryMapPanel"><summary>عرض قرى هذه الصفحة على الخريطة</summary><div id="directoryMap"></div></details><div class="grid" id="list"><div class="loading">جارٍ التحميل…</div></div>
      <div class="pager" id="pager"></div>
    </div></section>`;
  const form = document.getElementById('filters');
  form.sort.value = `${q.sort}:${q.order}`;
  const go = (over = {}) => {
    if (!scope.active()) return;
    const p = new URLSearchParams({ search: form.search.value.trim(), governorateId: governorateTouched ? form.governorateId.value : (form.governorateId.value || q.governorateId), sort: form.sort.value.split(':')[0], order: form.sort.value.split(':')[1], page: '1', ...over });
    [...p.keys()].forEach((k) => !p.get(k) && p.delete(k));
    location.hash = '#/villages?' + p;
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); go(); }, { signal: scope.signal });
  let governorateTouched = false;
  form.governorateId.addEventListener('change', () => { governorateTouched = true; go(); }, { signal: scope.signal });
  form.sort.addEventListener('change', () => go(), { signal: scope.signal });
  let timer; scope.cleanup(() => clearTimeout(timer)); form.search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => go(), 450); }, { signal: scope.signal });

  const loadGovernorates = () => api('/governorates').then((g) => {
    form.governorateId.insertAdjacentHTML('beforeend', g.data.map((x) => `<option value="${esc(x.id)}">${esc(gov(x))}</option>`).join(''));
    if (!governorateTouched) form.governorateId.value = q.governorateId;
  }).catch(e => { if (scope.active()) { const box = document.getElementById('filterError'); box.innerHTML = errorBox(e) + '<button class="btn btn--ghost btn--sm" type="button" data-retry>إعادة تحميل المحافظات</button>'; box.onclick = () => { box.innerHTML = ''; loadGovernorates(); }; } });
  loadGovernorates();
  try {
    const p = new URLSearchParams({ page: q.page, limit: '12', sort: q.sort, order: q.order });
    if (q.search) p.set('search', q.search);
    if (q.governorateId) p.set('governorateId', q.governorateId);
    const res = await api('/villages?' + p);
    document.getElementById('count').textContent = `${num(res.meta.total)} قرية`;
    document.getElementById('list').innerHTML = res.data.length ? res.data.map(villageCard).join('') : '<p class="empty">ما في قرى بهذا البحث.</p>';
    const mapPanel = document.getElementById('directoryMapPanel');
    // The map shows exactly the current result page; pagination stays explicit.
    mapPanel?.addEventListener('toggle', () => { if (mapPanel.open && scope.active() && !mapPanel.dataset.loaded) { mapPanel.dataset.loaded = '1';
      mountMap({ container: document.getElementById('directoryMap'), scope, title: tr('خريطة قرى هذه الصفحة', 'Map of the villages on this page'), note: tr(`تعرض الخريطة قرى الصفحة ${num(res.meta.page)} من ${num(res.meta.totalPages)} فقط (${num(res.data.length)} من ${num(res.meta.total)}).`, `The map shows only the villages of page ${num(res.meta.page)} of ${num(res.meta.totalPages)} (${num(res.data.length)} of ${num(res.meta.total)}).`),
        points: res.data.map(x => ({ latitude: x.latitude, longitude: x.longitude, label: x.nameAr, detail: gov(x.governorate), href: '#/village/' + encodeURIComponent(x.slug), kind: 'village' })) }); } }, { signal: scope.signal });
    document.getElementById('pager').innerHTML = res.meta.totalPages > 1 ? `
      <button class="btn btn--ghost btn--sm" ${res.meta.hasPrevPage ? '' : 'disabled'} data-page="${res.meta.page - 1}">السابق</button>
      <span>صفحة ${num(res.meta.page)} من ${num(res.meta.totalPages)}</span>
      <button class="btn btn--ghost btn--sm" ${res.meta.hasNextPage ? '' : 'disabled'} data-page="${res.meta.page + 1}">التالي</button>` : '';
    document.querySelectorAll('#pager [data-page]').forEach((b) => b.addEventListener('click', () => go({ page: b.dataset.page }), { signal: scope.signal }));
  } catch (e) { if (scope.active()) { const box = document.getElementById('list'); box.innerHTML = errorBox(e) + '<button class="btn btn--ghost btn--sm" type="button" data-retry>إعادة المحاولة</button>'; box.onclick = () => pageVillages(params); } }
}

async function pageVillage(slug) {
  if (!scope.active()) return;
  const current = detailRequests.next();
  $app.innerHTML = '<div class="loading">جارٍ تحميل القرية…</div>';
  let v;
  try { v = (await api('/villages/' + encodeURIComponent(slug))).data; } catch (e) {
    if (!scope.active() || !current() || isCancelled(e)) return;
    $app.innerHTML = `<section class="section"><div class="wrap">${e.status === 404 ? '<h2>القرية غير موجودة</h2><a class="btn" href="#/villages">رجوع للقرى</a>' : errorBox(e)}</div></section>`;
    if (scope.active() && e.status !== 404) { $app.insertAdjacentHTML('beforeend', '<button type="button" id="retryVillage">إعادة المحاولة</button>'); document.getElementById('retryVillage').onclick = () => { if (current()) return pageVillage(slug); }; }
    return;
  }
  if (!scope.active() || !current()) return;
  const hasCoords = v.latitude != null && v.longitude != null;
  $app.innerHTML = `
    <section class="vhero">${img(photoFor(v.slug), 2000)}
      <div class="wrap vhero__body">
        <p class="kicker" style="color:#f0c9a8" data-user-content>${esc(gov(v.governorate))}</p>
        <h1>${esc(v.nameAr)}</h1><p>صورة توضيحية عامة، وليست توثيقاً للقرية</p>
        ${v.nameEn ? `<span class="vhero__en">${esc(v.nameEn)}</span>` : ''}
        <div style="margin-top:10px">${statusBadge(v.verificationStatus)}</div>${canManageVillage(session.user(),v) ? `<a class="btn" href="#/village/${encodeURIComponent(v.slug)}/edit">إدارة القرية</a>` : ''}${canContribute(session.user()) ? `<a class="btn btn--ghost" href="#/village/${encodeURIComponent(v.slug)}/names">إدارة الأسماء</a>` : ''}${canReview(session.user()) ? `<a class="btn btn--ghost" href="#/village/${encodeURIComponent(v.slug)}/geo">مراجعة الموقع الجغرافي</a>` : ''}
      </div>
    </section>
    <div class="wrap section" style="padding-top:32px">
      <div class="layout">
        <div>
          ${v.historicalOverview || v.nameOrigin || v.locationDescription ? `<div class="panel"><h2>عن القرية</h2>
            ${v.historicalOverview ? `<p data-user-content>${esc(v.historicalOverview)}</p>` : ''}
            ${v.locationDescription ? `<p><strong>الموقع:</strong> <span data-user-content>${esc(v.locationDescription)}</span></p>` : ''}
            ${v.nameOrigin ? `<p><strong>أصل الاسم:</strong> <span data-user-content>${esc(v.nameOrigin)}</span>${v.nameOriginSource ? ` ${sourceReference(v.nameOriginSource)}` : ''}</p>` : ''}
          </div>` : ''}
          <div class="panel" id="mapPanel"><h2>الخريطة</h2><div id="villageMap"><p role="status">جارٍ تحميل الخريطة…</p></div></div>
          <div class="panel" id="coveragePanel"><h2>اكتمال البيانات</h2><div id="coverageBody"></div></div>
          <div class="panel" id="population"><h2>السكان عبر السنين</h2><div class="loading" style="padding:24px">…</div></div>
          <div class="panel"><h2>الأرض وما عليها</h2>
            <div class="tabs" id="tabs" role="tablist" aria-label="أقسام القرية">${MODULES.map((m, i) => `<button type="button" role="tab" id="tab-${m.key}" aria-controls="tabBody" aria-selected="${!i}" tabindex="${i ? -1 : 0}" data-tab="${m.key}" class="${i ? '' : 'is-active'}">${m.title}</button>`).join('')}</div>
            <div id="contentCreate"></div><div id="tabBody" role="tabpanel" tabindex="0"></div><div id="tabReviewMsg" role="status"></div><div id="tabRecovery"></div>
          </div>
          <div class="panel"><h2>الأسماء البديلة</h2><div id="names"></div></div>
        </div>
        <aside class="aside">
          <div class="panel"><h2>بطاقة القرية</h2>
            <dl class="facts">
              <div><dt>المحافظة</dt><dd>${esc(gov(v.governorate) || '—')}</dd></div>
              <div><dt>الهيئة المحلية</dt><dd>${v.localAuthority ? `${esc(v.localAuthority.nameAr)} <span class="muted">(${esc(L(v.localAuthority.type))})</span>` : '—'}</dd></div>
              <div><dt>رمز PCBS</dt><dd>${esc(v.pcbsCode ?? '—')}</dd></div>
              <div><dt>الارتفاع</dt><dd>${v.elevationM != null ? num(v.elevationM) + ' م' : '—'}</dd></div>
              <div><dt>المساحة</dt><dd>${v.areaDunums != null ? num(v.areaDunums) + ' دونم' : '—'}</dd></div>
              <div><dt>الإحداثيات</dt><dd>${hasCoords ? `<a href="https://www.openstreetmap.org/?mlat=${v.latitude}&mlon=${v.longitude}#map=14/${v.latitude}/${v.longitude}" target="_blank" rel="noopener">على الخريطة</a>` : '—'}</dd></div>
            </dl>
          </div>
          <div class="panel" id="statsPanel"><h2>بالأرقام</h2><p class="muted">السجلات النشطة بجميع حالات المراجعة</p><div id="statsBody"></div></div>
          <div class="panel"><h2>قرى قريبة</h2><div id="nearby"><p class="empty">${hasCoords ? '…' : 'لا توجد إحداثيات بعد.'}</p></div><div id="nearbyRadius">${hasCoords ? '' : 'لا توجد إحداثيات لحساب القرب.'}</div></div>
          ${canReview(session.user()) ? `<div class="panel"><h2>مراجعة القرية</h2><div class="item__actions">
            ${canModerate(session.user(),v,'verify') ? `<button class="btn btn--ok btn--sm" data-mutation data-review="villages/${v.id}" data-act="verify" data-version="${v.version}" data-field="version">توثيق</button>` : ''}
            ${canModerate(session.user(),v,'reject') ? `<button class="btn btn--bad btn--sm" data-review="villages/${v.id}" data-act="reject" data-version="${v.version}" data-field="version">رفض</button>` : ''}</div><div id="villageReviewError"></div><div id="villageRecovery"></div></div>` : ''}
        </aside>
      </div>
    </div>`;

  const reviewIdentity = session.current?.()?.id ?? session.user()?.id;
  villageGate = mutationGate({root:$app,scope,session,onReconcile: () => {
    document.getElementById('villageRecovery').innerHTML = '<p>تعذّر تأكيد الحفظ. تحققي من البيانات قبل أي إجراء آخر.</p><button class="btn" id="villageFreshRead">إعادة تحميل البيانات</button>';
    document.getElementById('villageFreshRead').onclick = () => {
      if (scope.active() && reviewIdentity === (session.current?.()?.id ?? session.user()?.id)) reload();
    };
  }});
  renderNames(v);
  loadPopulation(v);
  const routeParams = new URLSearchParams(globalThis.location?.hash.split('?')[1] || '');
  const tabPages = {};
  let activeTab;
  const savePage = (key, page) => {
    const populationPage = new URLSearchParams(globalThis.location?.hash.split('?')[1] || '').get('populationPage');
    if (populationPage) routeParams.set('populationPage', populationPage);
    routeParams.set(key, String(page));
    if (globalThis.history?.replaceState && globalThis.location) history.replaceState(null, '', location.hash.split('?')[0] + '?' + routeParams);
  };
  const tabs = latestOnly();
  const showTab = async (key) => {
    const current = tabs.next(); activeTab = key;
    const initialPage = routeParams.get('tab') === key ? Number(routeParams.get('contentPage')) || 1 : 1;
    routeParams.set('tab', key);
    document.querySelectorAll('#tabs button').forEach(b => {
      const selected = b.dataset.tab === key;
      b.classList.toggle('is-active', selected); b.setAttribute('aria-selected', String(selected)); b.setAttribute('tabindex', selected ? '0' : '-1');
    });
    const m = MODULES.find(x => x.key === key);
    if (!m) return;
    document.getElementById('contentCreate').innerHTML = (routeParams.get('contentSaved') === '1' ? '<p role="status">تم حفظ الإجراء. القائمة أدناه تعرض البيانات الحالية.</p>' : '') + (canContribute(session.user()) ? `<a class="btn" href="${esc(contentHref(v.slug,key,'new',routeParams))}">إضافة سجل — ${esc(m.title)}</a>` : '');
    const body = document.getElementById('tabBody');
    body.setAttribute('aria-labelledby', 'tab-' + key);
    const panel = pagedPanel({ box: body, scope, request: api, path: `/villages/${v.id}/${key}`,
      page: tabPages[key] || initialPage,
      visible: () => current() && activeTab === key,
      onPage: page => { tabPages[key] = page; savePage('contentPage', page); },
      render: rows => {
      return rows.length ? `<div class="items">${rows.map((x) => `<div class="item">
          <a class="item__title" href="${esc(contentHref(v.slug,key,x.id,routeParams))}">${esc(m.name(x))}</a>
          <span class="item__meta"><span class="badge">${esc(L(m.type(x)))}</span>${statusBadge(x.verificationStatus)}${m.extra ? `<span>${esc(m.extra(x))}</span>` : ''}</span>
          ${sourceReference(x.sourceId)}
          ${x.description ? `<span class="muted" data-user-content>${esc(x.description)}</span>` : ''}
          ${lockedReviews.has(`${key}/${x.id}`) ? `<span class="item__actions"><span class="error">${tr('تعذّر تأكيد النتيجة أو تغيّر السجل. أعيدي تحميل البيانات قبل أي إجراء.', 'The outcome could not be confirmed or the record changed. Reload the data before any action.')}</span></span>` : ''}
          ${canReview(session.user()) && !lockedReviews.has(`${key}/${x.id}`) && Number.isSafeInteger(x.version) && x.version > 0 && x.version <= 2147483646 ? `<span class="item__actions">
            ${x.verificationStatus !== 'VERIFIED' ? `<button class="btn btn--ok btn--sm" ${pendingReviews.has(`${key}/${x.id}`) ? 'disabled' : ''} data-review="${key}/${esc(x.id)}" data-act="verify" data-version="${x.version}" data-field="version">توثيق</button>` : ''}
            ${x.verificationStatus !== 'REJECTED' ? `<button class="btn btn--bad btn--sm" ${pendingReviews.has(`${key}/${x.id}`) ? 'disabled' : ''} data-review="${key}/${esc(x.id)}" data-act="reject" data-version="${x.version}" data-field="version">رفض</button>` : ''}</span>` : ''}
        </div>`).join('')}</div>` : '<p class="empty">لا توجد سجلات لهذا القسم.</p>';
      }
    });
    return panel.load();
  };
  document.getElementById('tabs').addEventListener('click', e => e.target.dataset.tab && showTab(e.target.dataset.tab), { signal: scope.signal });
  document.getElementById('tabs').addEventListener('keydown', e => {
    const keys = MODULES.map(m => m.key); const index = keys.indexOf(activeTab);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? keys.length - 1 : e.key === 'ArrowLeft' ? (index + 1) % keys.length : e.key === 'ArrowRight' ? (index + keys.length - 1) % keys.length : -1;
    if (next < 0) return;
    e.preventDefault(); showTab(keys[next]); document.getElementById('tab-' + keys[next]).focus();
  }, { signal: scope.signal });
  showTab(MODULES.some(m => m.key === routeParams.get('tab')) ? routeParams.get('tab') : MODULES[0].key);

  loadVillageMap(v);
  loadPanel(document.getElementById('coverageBody'), scope, () => api(`/villages/${encodeURIComponent(v.id)}/coverage`), r => renderCoverage(r.data, { slug: v.slug, canAdd: canContribute(session.user()), canEditVillage: canManageVillage(session.user(), v) }));
  loadPanel(document.getElementById('statsBody'), scope, () => api(`/villages/${v.id}/statistics`), r => {
    const s = r.data;
    const top = (g) => g.byType.filter((t) => t.count).map((t) => `${L(t.type)} ${num(t.count)}`).join('، ') || '—';
    return `<dl class="facts"><div><dt>المعالم</dt><dd>${num(s.landmarks.total)}</dd></div><div><dt>الأنواع</dt><dd>${esc(top(s.landmarks))}</dd></div>
      <div><dt>المرافق</dt><dd>${num(s.facilities.total)}</dd></div><div><dt>الأنواع</dt><dd>${esc(top(s.facilities))}</dd></div></dl>`;
  });

  loadPanel(document.getElementById('nearby'), scope, () => api(`/villages/${encodeURIComponent(v.slug)}/nearby`), r => r.data.length ? '<h3>العلاقات المسجّلة</h3>' + r.data.map(n => `<p>${n.village ? `<a href="#/village/${encodeURIComponent(n.village.slug)}" data-user-content>${esc(n.village.nameAr)}</a>` : esc(n.placeName ?? tr('مكان غير متاح', 'Place unavailable'))} · ${esc(n.relation)} · ${esc(n.placeType)} · ${n.distanceKm == null ? tr('المسافة غير متاحة', 'Distance unavailable') : num(n.distanceKm) + tr(' كم', ' km')}</p>`).join('') : '<p>لا توجد علاقات قرب مسجّلة.</p>');
  if (hasCoords) loadPanel(document.getElementById('nearbyRadius'), scope, () => api(`/villages/${encodeURIComponent(v.slug)}/nearby?radiusKm=15`), r => r.data.length ? '<h3>ضمن 15 كم حسب الإحداثيات</h3>' + r.data.map(n => `<p><a href="#/village/${encodeURIComponent(n.slug)}" data-user-content>${esc(n.nameAr)}</a> · ${num(n.distanceKm)} ${tr('كم', 'km')}</p>`).join('') : '<p>لا توجد قرى ضمن 15 كم.</p>');

  $app.onclick = reviewHandler(reload);
  scope.cleanup(() => { $app.onclick = null; });
}

async function loadVillageMap(v) {
  const box = document.getElementById('villageMap');
  // Landmarks and facilities are paged (100 per request, the API maximum). Further pages load
  // only on an explicit click, up to MAP_MAX_PAGES per kind, so the map never fans out unbounded.
  const MAP_LIMIT = 100, MAP_MAX_PAGES = 5;
  const page = path => api(path).catch(error => { if (isCancelled(error)) throw error; return { error }; });
  const kinds = {
    landmarks: { label: tr('المعالم', 'Landmarks'), rows: [], meta: null, error: null, point: x => ({ latitude: x.latitude, longitude: x.longitude, label: x.nameAr || x.nameEn, detail: tr('معلم', 'Landmark') + ' · ' + L(x.landmarkType), href: contentHref(v.slug, 'landmarks', x.id), kind: 'landmark' }) },
    facilities: { label: tr('المرافق', 'Facilities'), rows: [], meta: null, error: null, point: x => ({ latitude: x.latitude, longitude: x.longitude, label: x.name, detail: tr('مرفق', 'Facility') + ' · ' + L(x.facilityType), href: contentHref(v.slug, 'facilities', x.id), kind: 'facility' }) },
  };
  let near = { data: [] }, map = null, loading = false;
  const fetchKind = async (key, n) => {
    const r = await page(`/villages/${v.id}/${key}?limit=${MAP_LIMIT}&page=${n}`);
    if (r.error) kinds[key].error = r.error; else { kinds[key].error = null; kinds[key].rows.push(...r.data); kinds[key].meta = r.meta; }
  };
  const more = key => { const k = kinds[key]; return !k.error && k.meta?.hasNextPage && k.meta.page < MAP_MAX_PAGES; };
  const notes = () => {
    const out = [];
    for (const k of Object.values(kinds)) {
      if (k.error) out.push(tr(`تعذّر تحميل ${k.label}.`, `${k.label} could not be loaded.`));
      else if (k.meta && k.meta.total > k.rows.length) out.push(tr(`${k.label}: تعرض الخريطة ${num(k.rows.length)} من ${num(k.meta.total)}.`, `${k.label}: the map shows ${num(k.rows.length)} of ${num(k.meta.total)}.`));
    }
    if (near.error) out.push(tr('تعذّر تحميل القرى القريبة.', 'Nearby villages could not be loaded.'));
    return out.join(' ');
  };
  const points = () => [{ latitude: v.latitude, longitude: v.longitude, label: v.nameAr, detail: tr('موقع القرية', 'Village location'), kind: 'village' },
    ...kinds.landmarks.rows.map(kinds.landmarks.point), ...kinds.facilities.rows.map(kinds.facilities.point),
    ...(near.data ?? []).map(x => ({ latitude: x.latitude, longitude: x.longitude, label: x.nameAr, detail: x.distanceKm != null ? tr(`قرية قريبة · ${num(x.distanceKm)} كم`, `Nearby village · ${num(x.distanceKm)} km`) : tr('قرية قريبة', 'Nearby village'), href: '#/village/' + encodeURIComponent(x.slug), kind: 'village-near' }))];
  const paintMore = () => {
    const slot = document.getElementById('villageMapMore'); if (!slot) return;
    const left = Object.keys(kinds).filter(more);
    const capped = Object.values(kinds).some(k => k.meta?.hasNextPage && k.meta.page >= MAP_MAX_PAGES);
    slot.innerHTML = (left.length ? `<button type="button" class="btn btn--ghost btn--sm" id="mapLoadMore" ${loading ? 'disabled' : ''}>${tr('تحميل المزيد من النقاط', 'Load more points')}</button>` : '')
      + (capped ? `<p class="muted">${tr('بلغت الخريطة الحد الأعلى للنقاط؛ القائمة الكاملة في تبويبي المعالم والمرافق.', 'The map reached its point limit; the full lists are in the Landmarks and Facilities tabs.')}</p>` : '');
    const button = document.getElementById('mapLoadMore');
    if (button) button.onclick = async () => {
      if (loading || !scope.active()) return;
      loading = true; paintMore();
      try { await Promise.all(left.map(key => fetchKind(key, kinds[key].meta.page + 1))); }
      catch (error) { if (isCancelled(error)) return; }
      finally { loading = false; }
      if (!scope.active()) return;
      map?.setPoints(points(), notes()); paintMore();
    };
  };
  try {
    [, , near] = await Promise.all([fetchKind('landmarks', 1), fetchKind('facilities', 1),
      v.latitude != null && v.longitude != null ? page(`/villages/${encodeURIComponent(v.slug)}/nearby?radiusKm=15`) : Promise.resolve({ data: [] })]);
    if (!scope.active()) return;
    box.innerHTML = '<div id="villageMapView"></div><div id="villageMapMore"></div>';
    map = mountMap({ container: document.getElementById('villageMapView') ?? box, scope, title: tr('خريطة ', 'Map of ') + v.nameAr, points: points(), note: notes() });
    paintMore();
  } catch (error) { if (scope.active() && !isCancelled(error)) box.innerHTML = errorBox(error); }
}

function renderNames(v) {
  const box = document.getElementById('names');
  const names = v.names || [];
  box.innerHTML = (names.length ? `<dl class="facts">${names.map((n) => `<div><dt>${esc(L(n.nameType))}${n.periodFrom != null || n.periodTo != null ? ` <span class="muted">(${esc(n.periodFrom ?? '')}–${esc(n.periodTo ?? '')})</span>` : ''}</dt><dd>${esc(n.name)} ${n.verificationStatus ? statusBadge(n.verificationStatus) : ''} · ${sourceReference(n.source)}${canContribute(session.user()) ? ` · <a href="#/village/${encodeURIComponent(v.slug)}/name/${encodeURIComponent(n.id)}">إدارة</a>` : ''}</dd></div>`).join('')}</dl>` : '<p class="empty">لا توجد أسماء بديلة مسجّلة.</p>')
    + (canContribute(session.user()) ? `<form class="form" id="nameForm" style="margin-top:16px">
        <div class="form-row">
          <div class="field"><label for="nm">اسم بديل</label><input class="input" id="nm" name="name" required maxlength="200"></div>
          <div class="field"><label for="nl">اللغة</label><select class="input" id="nl" name="language"><option value="ar">عربي</option><option value="en">English</option></select></div>
        </div>
        <div class="field"><label for="nt">النوع</label><select class="input" id="nt" name="nameType">${['FORMER', 'HISTORICAL', 'ALT_SPELLING', 'TRANSLITERATION'].map((t) => `<option value="${t}">${L(t)}</option>`).join('')}</select></div>
        <button class="btn" type="submit">أضف الاسم (يُراجع قبل التوثيق)</button><div id="nameMsg"></div>
      </form>` : '<p class="muted" style="margin-top:12px"><a href="#/login">سجّلي الدخول</a> لإضافة اسم بديل.</p>');
  const form = document.getElementById('nameForm');
  if (form) bindForm(form, document.getElementById('nameMsg'), scope, 'name', async values => {
    await api(`/villages/${v.id}/names`, { method: 'POST', auth: true, body: values });
    toast('تمت إضافة الاسم، بانتظار المراجعة'); reload();
  });

}

function loadPopulation(v) {
  const box = document.getElementById('population');
  box.innerHTML = '<h2>السكان عبر السنين</h2>' + (canContribute(session.user()) ? `<a class="btn btn--sm" href="#/village/${encodeURIComponent(v.slug)}/population/new">إضافة سجل سكان</a>` : '') + '<div id="growth"></div><h3>جميع سجلات السكان</h3><div id="populationRecords"></div>';
  loadPanel(document.getElementById('growth'), scope, () => api(`/villages/${v.id}/population-growth`), r => renderGrowth(r.data));
  pagedPanel({ box: document.getElementById('populationRecords'), scope, request: api,
    path: `/villages/${v.id}/population-records?includeAll=true&sort=referenceYear&order=asc`, render: renderPopulation,
    page: Number(new URLSearchParams(globalThis.location?.hash.split('?')[1] || '').get('populationPage')) || 1,
    onPage: page => { if (globalThis.history?.replaceState && globalThis.location) { const params = new URLSearchParams(location.hash.split('?')[1] || ''); params.set('populationPage', String(page)); history.replaceState(null, '', location.hash.split('?')[0] + '?' + params); } } }).load();
}

function reviewHandler(after) {
  return async function onClick(e) {
    const b = e.target.closest('[data-review]');
    if (!b || !scope.active() || pendingReviews.has(b.dataset.review)) return;
    const entity = b.dataset.review;
    if (entity.startsWith('villages/')) {
      if (!canReview(session.user())) return;
      try {
        const applied = await villageGate(() => api('/' + entity + '/' + b.dataset.act,
          {method:'POST',retryAuth:false,body:{version:Number(b.dataset.version)}}));
        if (applied) reload();
      } catch (error) {
        if (scope.active() && !isCancelled(error)) document.getElementById('villageReviewError').innerHTML = errorBox(error);
      }
      return;
    }
    // Same rules as the management gates: one write per row, a fresh read after success, and a
    // conflict or ambiguous outcome locks the row and asks for an explicit reload (never a replay).
    if (lockedReviews.has(entity) || !canReview(session.user())) return;
    pendingReviews.add(entity);
    const actions = () => [...document.querySelectorAll('[data-review]')].filter(button => button.dataset.review === entity);
    actions().forEach(button => { button.disabled = true; });
    const identity = session.current?.()?.id ?? session.user()?.id;
    let applied = false;
    try {
      await api(`/${entity}/${b.dataset.act}`, { method: 'POST', retryAuth: false, body: { [b.dataset.field]: Number(b.dataset.version) } });
      applied = true;
    } catch (err) {
      if (!scope.active() || isCancelled(err)) return;
      const ambiguous = !err.status || err.status >= 500 || err.status === 408 || err.status === 409 || err.code === 'TIMEOUT';
      document.getElementById('tabReviewMsg').innerHTML = errorBox(err);
      if (ambiguous) {
        lockedReviews.add(entity);
        document.getElementById('tabRecovery').innerHTML = `<p>${tr('قد يكون الإجراء نُفّذ أو تغيّر السجل. لن نعيد الإرسال تلقائياً؛ أعيدي تحميل البيانات للتحقق.', 'The action may have been applied or the record changed. Nothing is resent automatically; reload the data to check.')}</p><button type="button" class="btn" id="tabFreshRead">${tr('إعادة تحميل البيانات', 'Reload data')}</button>`;
        document.getElementById('tabFreshRead').onclick = () => { if (scope.active() && identity === (session.current?.()?.id ?? session.user()?.id)) after(); };
      }
    } finally {
      pendingReviews.delete(entity);
      if (!lockedReviews.has(entity)) actions().forEach(button => { button.disabled = false; });
    }
    if (applied && scope.active()) { toast(b.dataset.act === 'verify' ? tr('تم التوثيق', 'Verified') : tr('تم الرفض', 'Rejected')); after(); }
  };
}

function pageAbout() {
  $app.innerHTML = `
    <section class="vhero">${img(PHOTOS.rows, 2000)}<div class="wrap vhero__body"><p class="kicker" style="color:#f0c9a8">عن المنصة</p><h1>المعلومة ومصدرها وحالة مراجعتها</h1></div></section>
    <section class="section"><div class="wrap layout">
      <div>
        <div class="panel"><h2>كيف تعمل قريتي؟</h2>
          <p>أي شخص يقرأ. المحرّر يضيف معلومة مع مصدرها فتدخل <strong>قيد المراجعة</strong>. المراجِع يوثّقها أو يرفضها. وكل تعديل محفوظ في سجل التدقيق: من غيّر، ومتى، وماذا كان قبله.</p>
          <p>حين تختلف المصادر، مثل رقمين مختلفين لسكان القرية في نفس السنة، لا يُمسح أحدهما: يبقى الاثنان، ويختار المراجِع الرقم المفضّل.</p>
        </div>
        <div class="panel"><h2>الأدوار</h2>
          <dl class="facts">
            <div><dt>زائر</dt><dd>يقرأ كل شيء</dd></div>
            <div><dt>محرّر</dt><dd>يضيف ويعدّل ما أضافه قبل المراجعة</dd></div>
            <div><dt>مراجِع</dt><dd>يوثّق ويرفض ويوافق على طلبات التعديل</dd></div>
            <div><dt>مدير</dt><dd>يحذف ويدير المستخدمين</dd></div>
          </dl>
        </div>
      </div>
      <aside><div class="panel"><h2>المصادر</h2><p>الجهاز المركزي للإحصاء الفلسطيني (PCBS)، معهد الأبحاث التطبيقية (ARIJ)، اليونسكو، OpenStreetMap وGeoNames.</p></div></aside>
    </div></section>`;
}

return { home:pageHome, villages:pageVillages, village:pageVillage, about:pageAbout };
}

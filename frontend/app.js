'use strict';

/* ---------- Config ---------- */
const API = (() => { try { return localStorage.getItem('qaryati.api') || 'http://localhost:3000/api/v1'; } catch { return 'http://localhost:3000/api/v1'; } })();
const IMG = (id, w = 1400) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=70`;
const PHOTOS = {
  hero: { id: '1785440944109-4021897d9e13', alt: 'بستان زيتون وسنسلة حجرية تحت سماء زرقاء' },
  picking: { id: '1635097087993-1dbe24dbc2f9', alt: 'مزارعون يقطفون الزيتون عن الشجرة' },
  harvest: { id: '1753703986291-6f95a7f299ba', alt: 'فرز حبات الزيتون بعد القطاف' },
  rows: { id: '1762202754535-d455f57fd126', alt: 'صفوف أشجار الزيتون في بستان مشمس' },
  plough: { id: '1620901433789-1d2f85a93653', alt: 'فلاح يحرث الأرض بثورين' },
  village: { id: '1529080666093-e863229ff121', alt: 'قرية تحت سماء زرقاء' },
  rocks: { id: '1544475925-9199e8ed85ab', alt: 'شجرة بين الصخور' },
  net: { id: '1753703986174-95e74e094b0e', alt: 'زيتون وأوراق على شبكة القطاف' },
};
const CARD_PHOTOS = ['rows', 'village', 'picking', 'rocks', 'harvest', 'plough', 'net', 'hero'];
const photoFor = (key) => PHOTOS[CARD_PHOTOS[[...String(key)].reduce((a, c) => a + c.charCodeAt(0), 0) % CARD_PHOTOS.length]];

const LABELS = {
  VERIFIED: 'موثّق', PENDING: 'قيد المراجعة', REJECTED: 'مرفوض',
  ADMIN: 'مدير', REVIEWER: 'مراجِع', EDITOR: 'محرّر',
  MUNICIPALITY: 'بلدية', VILLAGE_COUNCIL: 'مجلس قروي', PROJECT_COMMITTEE: 'لجنة مشاريع',
  FORMER: 'اسم سابق', HISTORICAL: 'اسم تاريخي', ALT_SPELLING: 'تهجئة أخرى', TRANSLITERATION: 'نقل حرفي',
  HERITAGE_SITE: 'موقع تراثي', ARCHAEOLOGICAL: 'أثري', TRADITIONAL_BUILDING: 'مبنى تقليدي', SPRING: 'عين ماء',
  RELIGIOUS: 'ديني', VIEWPOINT: 'إطلالة', OTHER: 'أخرى',
  CRAFT: 'حرفة', FOOD: 'طعام', AGRI_PRACTICE: 'ممارسة زراعية', CUSTOM: 'عادة',
  CROP: 'محصول', LIVESTOCK: 'ثروة حيوانية', INDUSTRY: 'صناعة', TRADE: 'تجارة',
  SCHOOL: 'مدرسة', CLINIC: 'عيادة', LIBRARY: 'مكتبة', COMMUNITY_CENTER: 'مركز مجتمعي', PARK: 'حديقة', SPORTS: 'رياضة',
};
const L = (v) => LABELS[v] || v || '—';
const MODULES = [
  { key: 'landmarks', title: 'المعالم', name: (x) => x.nameAr || x.nameEn, type: (x) => x.landmarkType },
  { key: 'heritage', title: 'التراث', name: (x) => x.name, type: (x) => x.category },
  { key: 'economy', title: 'الاقتصاد والزراعة', name: (x) => x.name, type: (x) => x.category, extra: (x) => (x.isMajor ? 'نشاط رئيسي' : '') + (x.asOfYear ? ` · ${x.asOfYear}` : '') },
  { key: 'facilities', title: 'المرافق', name: (x) => x.name, type: (x) => x.facilityType, extra: (x) => (x.asOfYear ? String(x.asOfYear) : '') },
  { key: 'events', title: 'أحداث تاريخية', name: (x) => x.title, type: (x) => x.category, extra: (x) => (x.eventYear ? `${x.isApproximate ? 'حوالي ' : ''}${x.eventYear}` : '') },
];

/* ---------- Helpers ---------- */
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('ar-PS'));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
let session = store.get('qaryati.session'); // { accessToken, refreshToken, user }

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('is-on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('is-on'), 3200);
}

async function api(path, { method = 'GET', body, auth = false, retry = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session?.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  let res;
  try {
    res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('تعذّر الوصول إلى الخادم. تأكدي أن الـ API يعمل على ' + API);
  }
  if (res.status === 401 && session?.refreshToken && retry && path !== '/auth/refresh') {
    if (await refresh()) return api(path, { method, body, auth, retry: false });
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `خطأ ${res.status}`);
    err.status = res.status; err.code = data?.error?.code; err.details = data?.error?.details;
    throw err;
  }
  return data;
}
async function refresh() {
  try {
    const data = await api('/auth/refresh', { method: 'POST', body: { refreshToken: session.refreshToken }, retry: false });
    session = { ...session, accessToken: data.accessToken, refreshToken: data.refreshToken };
    store.set('qaryati.session', session);
    return true;
  } catch { setSession(null); return false; }
}
function setSession(s) { session = s; store.set('qaryati.session', s); renderNav(); }
const role = () => session?.user?.role;
const canReview = () => ['REVIEWER', 'ADMIN'].includes(role());
const errorBox = (e) => `<div class="error">${esc(e.message)}${e.details?.length ? '<br>' + e.details.map((d) => esc(d.message)).join('، ') : ''}</div>`;
const img = (p, w, cls = '') => `<img class="${cls}" src="${IMG(p.id, w)}" alt="${esc(p.alt)}" loading="lazy">`;
const statusBadge = (s) => `<span class="badge badge--${esc(s)}">${esc(L(s))}</span>`;

/* ---------- Nav ---------- */
function renderNav() {
  const r = location.hash || '#/';
  const link = (href, text) => `<a href="${href}" class="${r === href || (href !== '#/' && r.startsWith(href)) ? 'is-active' : ''}">${text}</a>`;
  document.getElementById('nav').innerHTML = [
    link('#/', 'الرئيسية'),
    link('#/villages', 'القرى'),
    link('#/about', 'عن المنصة'),
    session
      ? `<span class="nav__user">${esc(session.user?.fullName || '')} · ${esc(L(role()))}</span><button type="button" id="logout">خروج</button>`
      : `${link('#/login', 'دخول')}<a class="btn btn--sm" href="#/register">انضم كمحرّر</a>`,
  ].join('');
  document.getElementById('logout')?.addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST', body: { refreshToken: session.refreshToken } }); } catch { /* already gone */ }
    setSession(null); toast('تم تسجيل الخروج'); location.hash = '#/';
  });
}

/* ---------- Pages ---------- */
async function pageHome() {
  $app.innerHTML = `
    <section class="hero">
      ${img(PHOTOS.hero, 2000, 'hero__img')}
      <div class="wrap hero__body">
        <p class="kicker">ذاكرة الأرض والناس</p>
        <h1>قريتي</h1>
        <p>أسماء القرى الفلسطينية وتاريخها وسكانها ومعالمها وزرعها، موثّقة بمصادرها ومراجَعة قبل أن تُعتمد.</p>
        <form class="search" id="homeSearch" role="search">
          <input class="input" name="q" placeholder="ابحثي عن قرية: بيتا، بتير، جيوس…" aria-label="ابحث عن قرية">
          <button class="btn" type="submit">ابحث</button>
        </form>
      </div>
    </section>
    <div class="wrap"><div class="stats" id="stats">
      <div class="stat"><div class="stat__num">…</div><div class="stat__label">قرية موثّقة</div></div>
      <div class="stat"><div class="stat__num">…</div><div class="stat__label">محافظة</div></div>
      <div class="stat"><div class="stat__num">…</div><div class="stat__label">مصدر معتمد</div></div>
      <div class="stat"><div class="stat__num">2017–2026</div><div class="stat__label">سجل السكان بالسنوات</div></div>
    </div></div>
    <section class="section">
      <div class="wrap">
        <div class="section__head"><div><p class="kicker">من الشمال إلى الجنوب</p><h2>قرى من فلسطين</h2></div><a class="btn btn--ghost" href="#/villages">كل القرى</a></div>
        <div class="grid" id="featured"><div class="loading">جارٍ التحميل…</div></div>
      </div>
    </section>
    <section class="section section--paper">
      <div class="wrap">
        <div class="section__head"><div><p class="kicker">الأرض والناس</p><h2>موسم الزيتون، ذاكرة كل قرية</h2></div></div>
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
  });
  try {
    const [villages, govs, sources] = await Promise.all([api('/villages?limit=8&sort=nameAr&order=asc'), api('/governorates'), api('/sources?limit=1').catch(() => null)]);
    const s = document.querySelectorAll('#stats .stat__num');
    s[0].textContent = num(villages.meta.total); s[1].textContent = num(govs.data.length); s[2].textContent = num(sources?.meta?.total);
    document.getElementById('featured').innerHTML = villages.data.map(villageCard).join('');
    document.getElementById('govs').innerHTML = govs.data.map((g) => `<a class="chip" href="#/villages?governorateId=${g.id}">${esc(g.nameAr)}${g.villagesCount != null ? ` · ${num(g.villagesCount)}` : ''}</a>`).join('');
  } catch (e) { document.getElementById('featured').innerHTML = errorBox(e); }
}

function villageCard(v) {
  return `<a class="card" href="#/village/${encodeURIComponent(v.slug)}">
    ${img(photoFor(v.slug), 700, 'card__img')}
    <div class="card__body">
      <span class="card__title">${esc(v.nameAr)}</span>
      ${v.nameEn ? `<span class="card__en">${esc(v.nameEn)}</span>` : ''}
      <span class="muted">${esc(v.governorate?.nameAr || '')}</span>
      <span>${statusBadge(v.verificationStatus)}</span>
    </div></a>`;
}

async function pageVillages(params) {
  const q = { page: params.get('page') || '1', search: params.get('search') || '', governorateId: params.get('governorateId') || '', sort: params.get('sort') || 'nameAr', order: params.get('order') || 'asc' };
  $app.innerHTML = `
    <section class="section"><div class="wrap">
      <div class="section__head"><div><p class="kicker">دليل القرى</p><h2>القرى</h2></div><span class="muted" id="count"></span></div>
      <form class="filters" id="filters">
        <input class="input" name="search" placeholder="بحث بالاسم العربي أو الإنجليزي أو الاسم البديل" value="${esc(q.search)}">
        <select class="input" name="governorateId"><option value="">كل المحافظات</option></select>
        <select class="input" name="sort">
          <option value="nameAr:asc">الاسم (أ ← ي)</option><option value="nameAr:desc">الاسم (ي ← أ)</option>
          <option value="elevationM:desc">الأعلى ارتفاعاً</option><option value="createdAt:desc">الأحدث إضافة</option>
        </select>
      </form>
      <div class="grid" id="list"><div class="loading">جارٍ التحميل…</div></div>
      <div class="pager" id="pager"></div>
    </div></section>`;
  const form = document.getElementById('filters');
  form.sort.value = `${q.sort}:${q.order}`;
  const go = (over = {}) => {
    const p = new URLSearchParams({ search: form.search.value.trim(), governorateId: form.governorateId.value, sort: form.sort.value.split(':')[0], order: form.sort.value.split(':')[1], page: '1', ...over });
    [...p.keys()].forEach((k) => !p.get(k) && p.delete(k));
    location.hash = '#/villages?' + p;
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  form.governorateId.addEventListener('change', () => go());
  form.sort.addEventListener('change', () => go());
  let timer; form.search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => go(), 450); });

  api('/governorates').then((g) => {
    form.governorateId.insertAdjacentHTML('beforeend', g.data.map((x) => `<option value="${x.id}">${esc(x.nameAr)}</option>`).join(''));
    form.governorateId.value = q.governorateId;
  }).catch(() => {});
  try {
    const p = new URLSearchParams({ page: q.page, limit: '12', sort: q.sort, order: q.order });
    if (q.search) p.set('search', q.search);
    if (q.governorateId) p.set('governorateId', q.governorateId);
    const res = await api('/villages?' + p);
    document.getElementById('count').textContent = `${num(res.meta.total)} قرية`;
    document.getElementById('list').innerHTML = res.data.length ? res.data.map(villageCard).join('') : '<p class="empty">ما في قرى بهذا البحث.</p>';
    document.getElementById('pager').innerHTML = res.meta.totalPages > 1 ? `
      <button class="btn btn--ghost btn--sm" ${res.meta.hasPrevPage ? '' : 'disabled'} data-page="${res.meta.page - 1}">السابق</button>
      <span>صفحة ${num(res.meta.page)} من ${num(res.meta.totalPages)}</span>
      <button class="btn btn--ghost btn--sm" ${res.meta.hasNextPage ? '' : 'disabled'} data-page="${res.meta.page + 1}">التالي</button>` : '';
    document.querySelectorAll('#pager [data-page]').forEach((b) => b.addEventListener('click', () => go({ page: b.dataset.page })));
  } catch (e) { document.getElementById('list').innerHTML = errorBox(e); }
}

async function pageVillage(slug) {
  $app.innerHTML = '<div class="loading">جارٍ تحميل القرية…</div>';
  let v;
  try { v = (await api('/villages/' + encodeURIComponent(slug))).data; } catch (e) {
    $app.innerHTML = `<section class="section"><div class="wrap">${e.status === 404 ? '<h2>القرية غير موجودة</h2><a class="btn" href="#/villages">رجوع للقرى</a>' : errorBox(e)}</div></section>`;
    return;
  }
  const hasCoords = v.latitude != null && v.longitude != null;
  $app.innerHTML = `
    <section class="vhero">${img(photoFor(v.slug), 2000)}
      <div class="wrap vhero__body">
        <p class="kicker" style="color:#f0c9a8">${esc(v.governorate?.nameAr || '')}</p>
        <h1>${esc(v.nameAr)}</h1>
        ${v.nameEn ? `<span class="vhero__en">${esc(v.nameEn)}</span>` : ''}
        <div style="margin-top:10px">${statusBadge(v.verificationStatus)}</div>
      </div>
    </section>
    <div class="wrap section" style="padding-top:32px">
      <div class="layout">
        <div>
          ${v.historicalOverview || v.nameOrigin || v.locationDescription ? `<div class="panel"><h2>عن القرية</h2>
            ${v.historicalOverview ? `<p>${esc(v.historicalOverview)}</p>` : ''}
            ${v.locationDescription ? `<p><strong>الموقع:</strong> ${esc(v.locationDescription)}</p>` : ''}
            ${v.nameOrigin ? `<p><strong>أصل الاسم:</strong> ${esc(v.nameOrigin)}${v.nameOriginSource ? ` <span class="muted">(المصدر: ${v.nameOriginSource.url ? `<a href="${esc(v.nameOriginSource.url)}" target="_blank" rel="noopener">${esc(v.nameOriginSource.title)}</a>` : esc(v.nameOriginSource.title)})</span>` : ''}</p>` : ''}
          </div>` : ''}
          <div class="panel" id="population"><h2>السكان عبر السنين</h2><div class="loading" style="padding:24px">…</div></div>
          <div class="panel"><h2>الأرض وما عليها</h2>
            <div class="tabs" id="tabs">${MODULES.map((m, i) => `<button type="button" data-tab="${m.key}" class="${i ? '' : 'is-active'}">${m.title}</button>`).join('')}</div>
            <div id="tabBody"></div>
          </div>
          <div class="panel"><h2>الأسماء البديلة</h2><div id="names"></div></div>
        </div>
        <aside class="aside">
          <div class="panel"><h2>بطاقة القرية</h2>
            <dl class="facts">
              <div><dt>المحافظة</dt><dd>${esc(v.governorate?.nameAr || '—')}</dd></div>
              <div><dt>الهيئة المحلية</dt><dd>${v.localAuthority ? `${esc(v.localAuthority.nameAr)} <span class="muted">(${esc(L(v.localAuthority.type))})</span>` : '—'}</dd></div>
              <div><dt>رمز PCBS</dt><dd>${esc(v.pcbsCode || '—')}</dd></div>
              <div><dt>الارتفاع</dt><dd>${v.elevationM != null ? num(v.elevationM) + ' م' : '—'}</dd></div>
              <div><dt>المساحة</dt><dd>${v.areaDunums != null ? num(v.areaDunums) + ' دونم' : '—'}</dd></div>
              <div><dt>الإحداثيات</dt><dd>${hasCoords ? `<a href="https://www.openstreetmap.org/?mlat=${v.latitude}&mlon=${v.longitude}#map=14/${v.latitude}/${v.longitude}" target="_blank" rel="noopener">على الخريطة</a>` : '—'}</dd></div>
            </dl>
          </div>
          <div class="panel" id="statsPanel" hidden><h2>بالأرقام</h2><dl class="facts" id="statsBody"></dl></div>
          <div class="panel"><h2>قرى قريبة</h2><div id="nearby"><p class="empty">${hasCoords ? '…' : 'لا توجد إحداثيات بعد.'}</p></div></div>
          ${canReview() ? `<div class="panel"><h2>مراجعة القرية</h2><div class="item__actions">
            <button class="btn btn--ok btn--sm" data-review="villages/${v.id}" data-act="verify" data-version="${v.version}" data-field="version">توثيق</button>
            <button class="btn btn--bad btn--sm" data-review="villages/${v.id}" data-act="reject" data-version="${v.version}" data-field="version">رفض</button></div></div>` : ''}
        </aside>
      </div>
    </div>`;

  renderNames(v);
  loadPopulation(v);
  const tabCache = {};
  const showTab = async (key) => {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === key));
    const m = MODULES.find((x) => x.key === key);
    const body = document.getElementById('tabBody');
    body.innerHTML = '<div class="loading" style="padding:24px">…</div>';
    try {
      tabCache[key] ||= (await api(`/villages/${v.id}/${key}?limit=100`)).data;
      const rows = tabCache[key];
      body.innerHTML = rows.length ? `<div class="items">${rows.map((x) => `<div class="item">
          <span class="item__title">${esc(m.name(x))}</span>
          <span class="item__meta"><span class="badge">${esc(L(m.type(x)))}</span>${statusBadge(x.verificationStatus)}${m.extra ? `<span>${esc(m.extra(x))}</span>` : ''}</span>
          ${x.description ? `<span class="muted">${esc(x.description)}</span>` : ''}
          ${canReview() && x.verificationStatus !== 'VERIFIED' ? `<span class="item__actions">
            <button class="btn btn--ok btn--sm" data-review="${key}/${x.id}" data-act="verify" data-version="${x.version}" data-field="version">توثيق</button>
            <button class="btn btn--bad btn--sm" data-review="${key}/${x.id}" data-act="reject" data-version="${x.version}" data-field="version">رفض</button></span>` : ''}
        </div>`).join('')}</div>` : '<p class="empty">لا توجد سجلات موثّقة المصدر بعد لهذا القسم.</p>';
    } catch (e) { body.innerHTML = errorBox(e); }
  };
  document.getElementById('tabs').addEventListener('click', (e) => e.target.dataset.tab && showTab(e.target.dataset.tab));
  showTab(MODULES[0].key);

  api(`/villages/${v.id}/statistics`).then((r) => {
    const s = r.data;
    const top = (g) => g.byType.filter((t) => t.count).map((t) => `${L(t.type)} ${num(t.count)}`).join('، ') || '—';
    document.getElementById('statsBody').innerHTML = `<div><dt>المعالم</dt><dd>${num(s.landmarks.total)}</dd></div><div><dt>الأنواع</dt><dd>${esc(top(s.landmarks))}</dd></div>
      <div><dt>المرافق</dt><dd>${num(s.facilities.total)}</dd></div><div><dt>الأنواع</dt><dd>${esc(top(s.facilities))}</dd></div>`;
    document.getElementById('statsPanel').hidden = false;
  }).catch(() => {});

  if (hasCoords) {
    api(`/villages/${encodeURIComponent(v.slug)}/nearby?radiusKm=15`).then((r) => {
      document.getElementById('nearby').innerHTML = r.data.length
        ? `<dl class="facts">${r.data.slice(0, 8).map((n) => `<div><dt><a href="#/village/${encodeURIComponent(n.slug)}">${esc(n.nameAr)}</a></dt><dd>${num(n.distanceKm)} كم</dd></div>`).join('')}</dl>`
        : '<p class="empty">لا توجد قرى موثّقة ضمن 15 كم.</p>';
    }).catch(() => { document.getElementById('nearby').innerHTML = '<p class="empty">غير متاح.</p>'; });
  }

  $app.onclick = reviewHandler(() => pageVillage(slug));
}

function renderNames(v) {
  const box = document.getElementById('names');
  const names = v.names || [];
  box.innerHTML = (names.length ? `<dl class="facts">${names.map((n) => `<div><dt>${esc(L(n.nameType))}${n.periodFrom || n.periodTo ? ` <span class="muted">(${esc(n.periodFrom ?? '')}–${esc(n.periodTo ?? '')})</span>` : ''}</dt><dd>${esc(n.name)}</dd></div>`).join('')}</dl>` : '<p class="empty">لا توجد أسماء بديلة مسجّلة.</p>')
    + (session ? `<form class="form" id="nameForm" style="margin-top:16px">
        <div class="form-row">
          <div class="field"><label for="nm">اسم بديل</label><input class="input" id="nm" name="name" required maxlength="200"></div>
          <div class="field"><label for="nl">اللغة</label><select class="input" id="nl" name="language"><option value="ar">عربي</option><option value="en">English</option></select></div>
        </div>
        <div class="field"><label for="nt">النوع</label><select class="input" id="nt" name="nameType">${['FORMER', 'HISTORICAL', 'ALT_SPELLING', 'TRANSLITERATION'].map((t) => `<option value="${t}">${L(t)}</option>`).join('')}</select></div>
        <button class="btn" type="submit">أضف الاسم (يُراجع قبل التوثيق)</button><div id="nameMsg"></div>
      </form>` : '<p class="muted" style="margin-top:12px"><a href="#/login">سجّلي الدخول</a> لإضافة اسم بديل.</p>');
  document.getElementById('nameForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api(`/villages/${v.id}/names`, { method: 'POST', body: { name: f.name.value.trim(), language: f.language.value, nameType: f.nameType.value } });
      toast('تمت إضافة الاسم، بانتظار المراجعة'); pageVillage(v.slug);
    } catch (err) { document.getElementById('nameMsg').innerHTML = errorBox(err); }
  });
}

async function loadPopulation(v) {
  const box = document.getElementById('population');
  let points = [];
  let summary = null;
  try {
    const g = (await api(`/villages/${v.id}/population-growth`)).data;
    points = g.records.map((r) => ({ year: r.referenceYear, pop: r.population, pct: r.percentChange, est: r.isEstimate }));
    summary = g.summary;
  } catch {
    try {
      const r = await api(`/villages/${v.id}/population-records?limit=100&sort=referenceYear&order=asc`);
      points = r.data.map((x) => ({ year: x.referenceYear, pop: x.population, pct: null, est: x.isEstimate }));
    } catch (e) { box.innerHTML = '<h2>السكان عبر السنين</h2>' + errorBox(e); return; }
  }
  if (!points.length) { box.innerHTML = '<h2>السكان عبر السنين</h2><p class="empty">لا توجد سجلات سكان بعد.</p>'; return; }
  const W = 640; const H = 220; const P = 36;
  const max = Math.max(...points.map((p) => p.pop)); const min = Math.min(...points.map((p) => p.pop));
  const lo = Math.max(0, min - (max - min || max) * 0.3); const hi = max + (max - min || max) * 0.1;
  const x = (i) => (points.length === 1 ? W / 2 : W - P - (i * (W - 2 * P)) / (points.length - 1)); // RTL: oldest on the right
  const y = (p) => H - P - ((p - lo) / (hi - lo || 1)) * (H - 2 * P);
  const line = points.map((p, i) => `${x(i)},${y(p.pop)}`).join(' ');
  const area = `${x(0)},${H - P} ${line} ${x(points.length - 1)},${H - P}`;
  const total = summary || (points.length > 1 ? { fromYear: points[0].year, toYear: points.at(-1).year, change: points.at(-1).pop - points[0].pop, percentChange: Math.round(((points.at(-1).pop - points[0].pop) / points[0].pop) * 10000) / 100 } : null);
  box.innerHTML = `<h2>السكان عبر السنين</h2>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="منحنى السكان من ${points[0].year} إلى ${points.at(-1).year}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5f7232" stop-opacity=".35"/><stop offset="1" stop-color="#5f7232" stop-opacity="0"/></linearGradient></defs>
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="#d6c9ad"/>
      <polygon points="${area}" fill="url(#g)"/>
      <polyline points="${line}" fill="none" stroke="#3d4a22" stroke-width="2.5"/>
      ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.pop)}" r="4" fill="#b4532a"><title>${p.year}: ${num(p.pop)}${p.pct != null ? ` (${p.pct > 0 ? '+' : ''}${p.pct}%)` : ''}</title></circle>
        <text x="${x(i)}" y="${H - P + 18}" text-anchor="middle">${p.year}</text>`).join('')}
      <text x="${W - P}" y="${y(points[0].pop) - 10}" text-anchor="end">${num(points[0].pop)}</text>
      <text x="${P}" y="${y(points.at(-1).pop) - 10}" text-anchor="start">${num(points.at(-1).pop)}</text>
    </svg>
    ${total ? `<div class="growth-summary">
      <div><span class="muted">من ${total.fromYear} إلى ${total.toYear}</span><br><strong class="${total.change >= 0 ? 'up' : 'down'}">${total.change >= 0 ? '+' : ''}${num(total.change)} نسمة</strong></div>
      <div><span class="muted">نسبة النمو</span><br><strong class="${total.change >= 0 ? 'up' : 'down'}">${total.percentChange != null ? (total.percentChange > 0 ? '+' : '') + total.percentChange + '%' : '—'}</strong></div>
      <div><span class="muted">آخر رقم</span><br><strong>${num(points.at(-1).pop)}</strong></div>
    </div>` : ''}
    <p class="muted" style="font-size:.85rem;margin:.6em 0 0">${points.some((p) => p.est) ? 'تقديرات منتصف العام من الجهاز المركزي للإحصاء الفلسطيني (إسقاطات، وليست أرقام تعداد).' : ''}</p>`;
}

function reviewHandler(after) {
  return async function onClick(e) {
    const b = e.target.closest('[data-review]');
    if (!b) return;
    b.disabled = true;
    try {
      await api(`/${b.dataset.review}/${b.dataset.act}`, { method: 'POST', body: { [b.dataset.field]: Number(b.dataset.version) } });
      toast(b.dataset.act === 'verify' ? 'تم التوثيق' : 'تم الرفض');
    } catch (err) { toast(err.status === 409 ? 'تغيّر السجل في الأثناء، أعيدي المحاولة' : err.message); }
    after();
  };
}

function authLayout(title, sub, formHtml, photo) {
  return `<section class="auth">${img(photo, 1200, 'auth__img')}<div class="auth__body">
    <div><p class="kicker">قريتي</p><h2>${title}</h2><p class="muted">${sub}</p></div>${formHtml}</div></section>`;
}

function pageLogin() {
  $app.innerHTML = authLayout('تسجيل الدخول', 'للمحرّرين والمراجِعين. القراءة متاحة للجميع بدون حساب.', `
    <form class="form" id="f">
      <div class="field"><label for="e">البريد الإلكتروني</label><input class="input" id="e" name="email" type="email" required autocomplete="email" dir="ltr"></div>
      <div class="field"><label for="p">كلمة المرور</label><input class="input" id="p" name="password" type="password" required autocomplete="current-password" dir="ltr"></div>
      <button class="btn" type="submit">دخول</button><div id="msg"></div>
      <p class="muted">ما عندك حساب؟ <a href="#/register">سجّلي كمحرّرة</a></p>
    </form>`, PHOTOS.picking);
  document.getElementById('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const d = await api('/auth/login', { method: 'POST', body: { email: f.email.value.trim(), password: f.password.value } });
      setSession({ accessToken: d.accessToken, refreshToken: d.refreshToken, user: d.user });
      toast('أهلاً ' + (d.user.fullName || '')); location.hash = '#/villages';
    } catch (err) { document.getElementById('msg').innerHTML = errorBox(err); }
  });
}

function pageRegister() {
  $app.innerHTML = authLayout('انضمي كمحرّرة', 'أضيفي معلومة عن قريتك مع مصدرها، ويراجعها فريق المراجعة قبل اعتمادها.', `
    <form class="form" id="f">
      <div class="field"><label for="n">الاسم الكامل</label><input class="input" id="n" name="fullName" required autocomplete="name"></div>
      <div class="field"><label for="e">البريد الإلكتروني</label><input class="input" id="e" name="email" type="email" required autocomplete="email" dir="ltr"></div>
      <div class="field"><label for="p">كلمة المرور (8 أحرف على الأقل)</label><input class="input" id="p" name="password" type="password" minlength="8" required autocomplete="new-password" dir="ltr"></div>
      <button class="btn" type="submit">إنشاء الحساب</button><div id="msg"></div>
    </form>`, PHOTOS.plough);
  document.getElementById('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = { fullName: f.fullName.value.trim(), email: f.email.value.trim(), password: f.password.value };
    try {
      await api('/auth/register', { method: 'POST', body });
      const d = await api('/auth/login', { method: 'POST', body: { email: body.email, password: body.password } });
      setSession({ accessToken: d.accessToken, refreshToken: d.refreshToken, user: d.user });
      toast('تم إنشاء حسابك كمحرّرة'); location.hash = '#/villages';
    } catch (err) { document.getElementById('msg').innerHTML = errorBox(err); }
  });
}

function pageAbout() {
  $app.innerHTML = `
    <section class="vhero">${img(PHOTOS.rows, 2000)}<div class="wrap vhero__body"><p class="kicker" style="color:#f0c9a8">عن المنصة</p><h1>كل معلومة لها مصدر</h1></div></section>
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

/* ---------- Router ---------- */
async function route() {
  const [path, query = ''] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(query);
  renderNav();
  $app.onclick = null;
  window.scrollTo(0, 0);
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) return pageHome();
  if (parts[0] === 'villages') return pageVillages(params);
  if (parts[0] === 'village' && parts[1]) return pageVillage(decodeURIComponent(parts[1]));
  if (parts[0] === 'login') return pageLogin();
  if (parts[0] === 'register') return pageRegister();
  if (parts[0] === 'about') return pageAbout();
  $app.innerHTML = '<section class="section"><div class="wrap"><h2>الصفحة غير موجودة</h2><a class="btn" href="#/">الرئيسية</a></div></section>';
}

document.getElementById('apiBase').textContent = API;
window.addEventListener('hashchange', route);
route();

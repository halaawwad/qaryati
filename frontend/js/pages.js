import { PHOTOS, img, statusBadge, photoFor, MODULES, L } from './presentation.js';
import { esc, num, safeUrl, errorBox, toast } from './render.js';
import { canReview, canContribute } from './permissions.js';
import { bindForm } from './forms.js';
import { latestOnly } from './lifecycle.js';
import { isCancelled } from './errors.js';

export function createPages({ root: $app, scope, request, session, reload }) {
  const pendingReviews = new Set();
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
  }, { signal: scope.signal });
  try {
    const [villages, govs, sources] = await Promise.all([api('/villages?limit=8&sort=nameAr&order=asc'), api('/governorates'), api('/sources?limit=1').catch(() => null)]);
    const s = document.querySelectorAll('#stats .stat__num');
    s[0].textContent = num(villages.meta.total); s[1].textContent = num(govs.data.length); s[2].textContent = num(sources?.meta?.total);
    document.getElementById('featured').innerHTML = villages.data.map(villageCard).join('');
    document.getElementById('govs').innerHTML = govs.data.map((g) => `<a class="chip" href="#/villages?governorateId=${esc(g.id)}">${esc(g.nameAr)}${g.villagesCount != null ? ` · ${num(g.villagesCount)}` : ''}</a>`).join('');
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
        <input class="input" aria-label="البحث عن قرية" maxlength="100" name="search" placeholder="بحث بالاسم العربي أو الإنجليزي أو الاسم البديل" value="${esc(q.search)}">
        <select class="input" aria-label="المحافظة" name="governorateId"><option value="">كل المحافظات</option></select>
        <select class="input" aria-label="ترتيب القرى" name="sort">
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

  api('/governorates').then((g) => {
    form.governorateId.insertAdjacentHTML('beforeend', g.data.map((x) => `<option value="${esc(x.id)}">${esc(x.nameAr)}</option>`).join(''));
    if (!governorateTouched) form.governorateId.value = q.governorateId;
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
    document.querySelectorAll('#pager [data-page]').forEach((b) => b.addEventListener('click', () => go({ page: b.dataset.page }), { signal: scope.signal }));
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
            ${v.nameOrigin ? `<p><strong>أصل الاسم:</strong> ${esc(v.nameOrigin)}${v.nameOriginSource ? ` <span class="muted">(المصدر: ${safeUrl(v.nameOriginSource.url) ? `<a href="${esc(safeUrl(v.nameOriginSource.url))}" target="_blank" rel="noopener">${esc(v.nameOriginSource.title)}</a>` : esc(v.nameOriginSource.title)})</span>` : ''}</p>` : ''}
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
          ${canReview(session.user()) ? `<div class="panel"><h2>مراجعة القرية</h2><div class="item__actions">
            <button class="btn btn--ok btn--sm" data-review="villages/${v.id}" data-act="verify" data-version="${v.version}" data-field="version">توثيق</button>
            <button class="btn btn--bad btn--sm" data-review="villages/${v.id}" data-act="reject" data-version="${v.version}" data-field="version">رفض</button></div></div>` : ''}
        </aside>
      </div>
    </div>`;

  renderNames(v);
  loadPopulation(v);
  const tabCache = {};
  const tabs = latestOnly();
  const showTab = async (key) => {
    const current = tabs.next();
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === key));
    const m = MODULES.find((x) => x.key === key);
    const body = document.getElementById('tabBody');
    body.innerHTML = '<div class="loading" style="padding:24px">…</div>';
    try {
      tabCache[key] ||= (await api(`/villages/${v.id}/${key}?limit=100`)).data;
      if (!current() || !scope.active()) return;
      const rows = tabCache[key];
      body.innerHTML = rows.length ? `<div class="items">${rows.map((x) => `<div class="item">
          <span class="item__title">${esc(m.name(x))}</span>
          <span class="item__meta"><span class="badge">${esc(L(m.type(x)))}</span>${statusBadge(x.verificationStatus)}${m.extra ? `<span>${esc(m.extra(x))}</span>` : ''}</span>
          ${x.description ? `<span class="muted">${esc(x.description)}</span>` : ''}
          ${canReview(session.user()) && x.verificationStatus !== 'VERIFIED' ? `<span class="item__actions">
            <button class="btn btn--ok btn--sm" ${pendingReviews.has(`${key}/${x.id}`) ? 'disabled' : ''} data-review="${key}/${esc(x.id)}" data-act="verify" data-version="${x.version}" data-field="version">توثيق</button>
            <button class="btn btn--bad btn--sm" ${pendingReviews.has(`${key}/${x.id}`) ? 'disabled' : ''} data-review="${key}/${esc(x.id)}" data-act="reject" data-version="${x.version}" data-field="version">رفض</button></span>` : ''}
        </div>`).join('')}</div>` : '<p class="empty">لا توجد سجلات موثّقة المصدر بعد لهذا القسم.</p>';
    } catch (e) { if (current() && scope.active()) body.innerHTML = errorBox(e); }
  };
  document.getElementById('tabs').addEventListener('click', (e) => e.target.dataset.tab && showTab(e.target.dataset.tab), { signal: scope.signal });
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

  $app.onclick = reviewHandler(reload);
  scope.cleanup(() => { $app.onclick = null; });
}

function renderNames(v) {
  const box = document.getElementById('names');
  const names = v.names || [];
  box.innerHTML = (names.length ? `<dl class="facts">${names.map((n) => `<div><dt>${esc(L(n.nameType))}${n.periodFrom || n.periodTo ? ` <span class="muted">(${esc(n.periodFrom ?? '')}–${esc(n.periodTo ?? '')})</span>` : ''}</dt><dd>${esc(n.name)}</dd></div>`).join('')}</dl>` : '<p class="empty">لا توجد أسماء بديلة مسجّلة.</p>')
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
    if (!b || !scope.active() || pendingReviews.has(b.dataset.review)) return;
    const entity = b.dataset.review;
    pendingReviews.add(entity);
    const actions = () => [...document.querySelectorAll('[data-review]')].filter(button => button.dataset.review === entity);
    actions().forEach(button => { button.disabled = true; });
    try {
      await api(`/${b.dataset.review}/${b.dataset.act}`, { method: 'POST', body: { [b.dataset.field]: Number(b.dataset.version) } });
      toast(b.dataset.act === 'verify' ? 'تم التوثيق' : 'تم الرفض');
    } catch (err) { if (!scope.active() || isCancelled(err)) return; toast(err.status === 409 ? 'تغيّر السجل في الأثناء، أعيدي المحاولة' : err.message); }
    finally {
      pendingReviews.delete(entity);
      actions().forEach(button => { button.disabled = false; });
    }
    if (scope.active()) after();
  };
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

return { home:pageHome, villages:pageVillages, village:pageVillage, about:pageAbout };
}

import { esc, num, errorBox } from './render.js';
import { statusBadge, L } from './presentation.js';
import { canContribute, canDelete, canReview, editorEditNote } from './permissions.js';
import { bindForm } from './forms.js';
import { recoveryGate, actionError } from './management-actions.js';
import { sourceSelectorMarkup, bindSourceSelector } from './source-selector.js';
import { createSourceResolver } from './source-resolver.js';
import { sourceReference, pagedPanel } from './public-data.js';
import { payloadFor, fieldMarkup } from './management-fields.js';
import { isoDateValid } from './content-fields.js';
import { ApiError, isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr, t as translate } from './i18n.js';

export const populationFields = [
  ['population','عدد السكان','integer'], ['referenceYear','السنة المرجعية','integer'],
  ['referenceDate','تاريخ مرجعي بصيغة ISO مع المنطقة الزمنية (اختياري)'],
  ['isEstimate','قيمة تقديرية','enum',['false','true']], ['notes','ملاحظات','long'], ['sourceId','المصدر (مطلوب)','uuid']
];
const MAX_VERSION = 2147483647;
export const populationVersion = record => Number.isSafeInteger(record?.version) && record.version > 0 && record.version < MAX_VERSION;
// Presentation hints only; the server decides. Editors cannot prove ownership from the public DTO.
export const canEditPopulation = (user, record) => populationVersion(record) && (canReview(user)
  ? ['PENDING','VERIFIED'].includes(record.verificationStatus)
  : user?.role === 'EDITOR' && record.verificationStatus === 'PENDING' && record.isOwn === true);
export const canProposePopulation = (user, record) => user?.role === 'EDITOR' && record?.verificationStatus === 'VERIFIED' && populationVersion(record);
export const canModeratePopulation = (user, record, action) => canReview(user) && populationVersion(record) &&
  (action === 'verify' ? record.verificationStatus === 'PENDING' || (record.verificationStatus === 'VERIFIED' && record.needsReview) || record.verificationStatus === 'REJECTED'
    : action === 'reject' ? record.verificationStatus !== 'REJECTED'
    : action === 'preferred' ? !record.isPreferred : false);

const normalize = record => record && {...record, isEstimate: String(record.isEstimate)};
// Builds the changed-field object shared by PATCH and change-request proposals.
export function populationChanges(values, original = null) {
  const prior = normalize(original);
  const body = payloadFor(populationFields, {...values, isEstimate: String(values.isEstimate ?? prior?.isEstimate ?? 'false')}, prior);
  const fail = (key, message) => { throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.'+key,message}]); };
  if (!original && !body.sourceId) fail('sourceId','اختاري مصدراً لسجل السكان.');
  if ('sourceId' in body && !body.sourceId) fail('sourceId','لا يمكن إزالة مصدر سجل السكان.');
  if ('population' in body && (body.population == null || body.population < 1 || body.population > MAX_VERSION)) fail('population','عدد صحيح من 1 إلى 2147483647.');
  if ('referenceYear' in body && (body.referenceYear == null || body.referenceYear < 1800 || body.referenceYear > 2100)) fail('referenceYear','السنة بين 1800 و2100.');
  if (body.referenceDate != null && !isoDateValid(body.referenceDate)) fail('referenceDate','أدخلي تاريخاً مثل 2017-12-01T00:00:00Z.');
  if (body.notes?.length > 5000) fail('notes','الحد الأقصى 5000 حرف.');
  if ('isEstimate' in body) body.isEstimate = body.isEstimate === 'true';
  return body;
}

export function createPopulationPages({ root, scope, request, session, reload, confirm = message => globalThis.confirm(translate(message)) }) {
  const kit = createPageKit({ root, scope, request, session });
  const { node, api, current, layout } = kit;
  const failed = (title, error, retry) => {
    if (!current() || isCancelled(error)) return;
    layout(title, errorBox(error) + '<button type="button" class="btn" id="pageRetry">إعادة المحاولة</button>');
    node('pageRetry').onclick = () => { if (current()) retry(); };
  };
  const recordForm = (record, selected) => `${populationFields.map(field => field[0] === 'sourceId'
      ? sourceSelectorMarkup('sourceId', field[1], selected, true)
      : fieldMarkup(field, record?.[field[0]] == null ? (field[0] === 'isEstimate' ? 'false' : null) : String(record[field[0]]))).join('')}`;

  async function populationCreate(slug) {
    layout('إضافة سجل سكان', '<p role="status">جارٍ التحميل…</p>');
    if (!canContribute(session.user())) return layout('إضافة سجل سكان', '<p>الإضافة متاحة للمساهمين بعد تسجيل الدخول.</p><a href="#/login">تسجيل الدخول</a>');
    let village;
    try { village = (await api('/villages/' + encodeURIComponent(slug))).data; } catch (error) { return failed('إضافة سجل سكان', error, () => populationCreate(slug)); }
    if (!current()) return;
    const back = `#/village/${encodeURIComponent(village.slug)}`;
    layout(tr('إضافة سجل سكان — ', 'Add population record — ') + village.nameAr, `<p><a href="${esc(back)}">العودة إلى ${esc(village.nameAr)}</a></p>
      <p class="muted">يمكن تسجيل أكثر من قيمة للسنة نفسها من مصادر مختلفة؛ يختار المراجِع القيمة المفضّلة لاحقاً.</p>
      <form class="form" id="populationForm">${recordForm(null, null)}<button type="submit" class="btn" data-mutation>حفظ</button><div id="formMsg" role="status"></div></form><div id="recovery"></div>`);
    const gate = recoveryGate({ root, scope, session, reload, confirm, createHref: back });
    bindSourceSelector({ root, scope, request: api, name: 'sourceId', required: true });
    bindForm(node('populationForm'), node('formMsg'), scope, values => populationChanges(values), async values => {
      if (!canContribute(session.user())) throw new ApiError(403);
      let saved;
      const applied = await gate(async () => { saved = (await api(`/villages/${encodeURIComponent(village.id)}/population-records`, { method: 'POST', body: populationChanges(values) })).data; });
      if (applied && current()) location.hash = '#/population/' + encodeURIComponent(saved.id);
    });
  }

  async function populationDetail(id) {
    layout('سجل سكان', '<p role="status">جارٍ التحميل…</p>');
    let record, village, preferred = null, selected = null;
    try {
      record = (await api('/population-records/' + encodeURIComponent(id))).data;
      village = (await api('/villages/' + encodeURIComponent(record.villageId))).data;
      if (canModeratePopulation(session.user(), record, 'preferred')) {
        const slot = await api(`/villages/${encodeURIComponent(record.villageId)}/population-records?referenceYear=${encodeURIComponent(record.referenceYear)}&limit=1`);
        preferred = slot.data.find(row => row.isPreferred && row.referenceYear === record.referenceYear) ?? null;
      }
      if (canEditPopulation(session.user(), record) || canProposePopulation(session.user(), record)) {
        try { selected = (await api('/sources/' + encodeURIComponent(record.sourceId))).data; }
        catch (error) { if (!current() || isCancelled(error)) return; selected = { id: record.sourceId, title: 'المصدر الحالي (تعذّر تحميل العنوان)' }; }
      }
    } catch (error) { return failed('سجل سكان', error, () => populationDetail(id)); }
    if (!current()) return;
    const user = session.user();
    const editable = canEditPopulation(user, record), propose = canProposePopulation(user, record);
    const actions = ['verify','reject','preferred'].filter(action => canModeratePopulation(user, record, action));
    const labels = { verify: 'توثيق', reject: 'رفض', preferred: 'جعلها القيمة المفضّلة لهذه السنة', delete: 'حذف' };
    if (canDelete(user)) actions.push('delete');
    const back = `#/village/${encodeURIComponent(village.slug)}`;
    layout(tr(`سكان ${village.nameAr} · ${record.referenceYear}`, `Population of ${village.nameAr} · ${record.referenceYear}`), `<p><a href="${esc(back)}">العودة إلى ${esc(village.nameAr)}</a></p>
      ${statusBadge(record.verificationStatus)} <span class="badge">${record.isPreferred ? 'مفضّل (لا يعني موثّقاً)' : 'غير مفضّل'}</span>${record.needsReview ? ' <span class="badge badge--PENDING">يحتاج مراجعة: قيمة غير معتادة</span>' : ''}
      <dl class="facts management-details">
        <div><dt>عدد السكان</dt><dd>${num(record.population)}</dd></div><div><dt>السنة المرجعية</dt><dd>${esc(record.referenceYear)}</dd></div>
        <div><dt>التاريخ المرجعي</dt><dd>${esc(record.referenceDate ?? 'غير متاح')}</dd></div>
        <div><dt>النوع</dt><dd>${record.isEstimate ? 'تقدير' : 'قيمة غير تقديرية بحسب السجل'}</dd></div>
        <div><dt>ملاحظات</dt><dd>${esc(record.notes ?? 'غير متاح')}</dd></div></dl>
      ${sourceReference(record.sourceId)}
      ${actions.includes('preferred') ? `<p class="muted">${tr(`القيمة المفضّلة الحالية لسنة ${esc(record.referenceYear)}:`, `Current preferred value for ${esc(record.referenceYear)}:`)} ${preferred ? `<a href="#/population/${encodeURIComponent(preferred.id)}">${num(preferred.population)}</a>` : tr('لا توجد', 'none')}.</p>` : ''}
      <div class="item__actions">${actions.map(action => `<button type="button" class="btn ${action === 'verify' ? 'btn--ok' : ['reject','delete'].includes(action) ? 'btn--bad' : ''}" data-mutation data-population-action="${action}">${labels[action]}</button>`).join('')}</div>
      <div id="actionMsg" role="status"></div><div id="recovery"></div>
      ${editable ? `<h2>تعديل السجل</h2><p class="muted">تُرسل الحقول المتغيرة فقط؛ الحقل الاختياري الفارغ يُمسح.</p><form class="form" id="populationForm">${recordForm(record, selected)}<button type="submit" class="btn" data-mutation>حفظ التعديل</button><div id="formMsg" role="status"></div></form>` : ''}
      ${propose ? `<h2>اقتراح تعديل (طلب تغيير)</h2><p class="muted">السجل موثّق، لذا يُقدَّم التعديل كطلب يراجعه مراجِع آخر. لا يتغير السجل حتى الموافقة.</p>
        <form class="form" id="proposalForm">${recordForm(record, selected)}<div class="field"><label for="field-reason">سبب التعديل (اختياري)</label><textarea class="input" id="field-reason" name="reason" rows="3"></textarea></div>
        <button type="submit" class="btn" data-mutation>إرسال طلب التغيير</button><div id="formMsg" role="status"></div></form>` : ''}
      ${!editable && !propose && canContribute(user) ? `<p class="muted">${record.verificationStatus === 'REJECTED' ? 'السجل المرفوض لا يُعدّل مباشرة.' : user.role === 'EDITOR' ? esc(editorEditNote(user, record)) : 'التعديل غير متاح لهذا السجل.'}</p>` : ''}`);
    createSourceResolver({ root, scope, request: api });
    const gate = recoveryGate({ root, scope, session, reload, confirm });
    if (editable || propose) bindSourceSelector({ root, scope, request: api, name: 'sourceId', selected, required: true });
    if (editable) bindForm(node('populationForm'), node('formMsg'), scope, values => populationChanges(values, record), async values => {
      if (!canEditPopulation(session.user(), record)) throw new ApiError(403);
      const body = { ...populationChanges(values, record), expectedVersion: record.version };
      if (await gate(() => api('/population-records/' + encodeURIComponent(record.id), { method: 'PATCH', body })) && current()) reload();
    });
    if (propose) bindForm(node('proposalForm'), node('formMsg'), scope, values => populationChanges(values, record), async values => {
      if (!canProposePopulation(session.user(), record)) throw new ApiError(403);
      const reason = String(values.reason ?? '').trim();
      if (reason.length > 5000) throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.reason',message:'الحد الأقصى 5000 حرف.'}]);
      const body = { entityType: 'PopulationRecord', entityId: record.id, baseVersion: record.version, proposedChanges: populationChanges(values, record), ...(reason ? { reason } : {}) };
      let saved;
      const applied = await gate(async () => { saved = (await api('/change-requests', { method: 'POST', body })).data; });
      if (applied && current()) location.hash = '#/change-request/' + encodeURIComponent(saved.id);
    });
    root.querySelectorAll('[data-population-action]').forEach(button => button.addEventListener('click', async () => {
      const action = button.dataset.populationAction;
      if (!current() || (action === 'delete' ? !canDelete(session.user()) : !canModeratePopulation(session.user(), record, action))) return;
      if (action === 'delete' && !confirm('حذف سجل السكان هذا؟ سيختفي من العرض العام.')) return;
      if (action === 'preferred' && !confirm(preferred ? tr(`استبدال القيمة المفضّلة الحالية (${preferred.population}) بهذه القيمة؟`, `Replace the current preferred value (${preferred.population}) with this value?`) : 'جعل هذه القيمة مفضّلة لهذه السنة؟')) return;
      const path = '/population-records/' + encodeURIComponent(record.id) + (action === 'delete' ? '' : '/' + action);
      const body = action === 'delete' ? undefined : action === 'preferred'
        ? { expectedVersion: record.version, expectedPreferred: preferred ? { id: preferred.id, version: preferred.version } : null }
        : { expectedVersion: record.version };
      try {
        const applied = await gate(() => api(path, { method: action === 'delete' ? 'DELETE' : 'POST', ...(body ? { body } : {}) }));
        if (applied && current()) { if (action === 'delete') location.hash = back; else reload(); }
      } catch (error) { if (current()) actionError(node('actionMsg'), error, scope); }
    }, { signal: scope.signal }));
  }

  // -- Change requests (backend scope: updates to verified PopulationRecord only) --
  const withdrawn = cr => cr.status === 'REJECTED' && cr.reviewedById && cr.reviewedById === cr.requestedById;
  const crStatus = cr => withdrawn(cr) ? '<span class="badge badge--REJECTED">سحبه مقدّم الطلب</span>'
    : `<span class="badge badge--${esc(cr.status)}">${esc({ PENDING: 'قيد المراجعة', APPROVED: 'تمت الموافقة', REJECTED: 'مرفوض' }[cr.status] ?? cr.status)}</span>`;
  const STATUSES = ['PENDING','APPROVED','REJECTED'];
  const fieldLabel = key => populationFields.find(f => f[0] === key)?.[1] ?? key;
  const show = (key, value) => value === undefined ? '—' : value === null ? 'فارغ' : key === 'isEstimate' ? (value ? 'تقدير' : 'غير تقديري') : key === 'sourceId' ? sourceReference(value) : esc(key === 'population' ? num(value) : value);

  async function changeRequests(params = new URLSearchParams()) {
    const user = session.user();
    if (!canContribute(user)) return layout('طلبات التغيير', '<p>طلبات التغيير متاحة للمحرّرين والمراجعين بعد تسجيل الدخول.</p><a href="#/login">تسجيل الدخول</a>');
    const status = STATUSES.includes(params.get('status')) ? params.get('status') : (canReview(user) && !params.has('status') ? 'PENDING' : '');
    layout(canReview(user) ? 'طابور طلبات التغيير' : 'طلبات التغيير الخاصة بي', `<p class="muted">طلبات التغيير مدعومة حالياً لتعديل سجلات السكان الموثّقة فقط. ${canReview(user) ? 'لا يمكن الموافقة على طلب قدّمتِه بنفسك.' : 'تظهر هنا طلباتك فقط.'}</p>
      <form class="filters" id="crFilters"><label>الحالة<select class="input" name="status"><option value="">جميع الحالات</option>${STATUSES.map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${esc({PENDING:'قيد المراجعة',APPROVED:'تمت الموافقة',REJECTED:'مرفوض أو مسحوب'}[s])}</option>`).join('')}</select></label><button type="submit" class="btn">تطبيق</button></form><div id="crList"></div>`);
    node('crFilters').addEventListener('submit', event => { event.preventDefault(); if (!current()) return;
      location.hash = '#/change-requests?status=' + encodeURIComponent(node('crFilters').elements.namedItem('status').value);
    }, { signal: scope.signal });
    const query = new URLSearchParams(); if (status) query.set('status', status);
    await pagedPanel({ box: node('crList'), scope, request: api, path: '/change-requests?' + query, page: Number(params.get('page')) || 1,
      render: rows => `<div class="table-scroll"><table><caption>طلبات التغيير</caption><thead><tr><th>الطلب</th><th>الحالة</th><th>الحقول المقترحة</th><th>أُنشئ</th><th>مقدّم الطلب</th></tr></thead><tbody>${rows.map(cr => `<tr>
        <td><a href="#/change-request/${encodeURIComponent(cr.id)}">عرض الطلب</a></td><td>${crStatus(cr)}</td>
        <td>${esc(Object.keys(cr.proposedChanges ?? {}).map(fieldLabel).join('، '))}</td><td>${esc(String(cr.createdAt ?? '').slice(0,10))}</td>
        <td>${cr.requestedById === user.id ? 'أنتِ' : 'مستخدم آخر'}</td></tr>`).join('')}</tbody></table></div>`
    }).load();
  }

  async function changeRequestDetail(id) {
    layout('طلب تغيير', '<p role="status">جارٍ التحميل…</p>');
    if (!canContribute(session.user())) return layout('طلب تغيير', '<p>يلزم تسجيل الدخول.</p><a href="#/login">تسجيل الدخول</a>');
    let cr, record = null, recordError = null;
    try {
      cr = (await api('/change-requests/' + encodeURIComponent(id))).data;
      try { record = (await api('/population-records/' + encodeURIComponent(cr.entityId))).data; }
      catch (error) { if (!current() || isCancelled(error)) return; recordError = error; }
    } catch (error) { return failed('طلب تغيير', error, () => changeRequestDetail(id)); }
    if (!current()) return;
    const user = session.user(), own = cr.requestedById === user.id, pending = cr.status === 'PENDING';
    const stale = record && record.version !== cr.baseVersion;
    const actions = [];
    if (pending && canReview(user) && !own) actions.push('approve','reject');
    if (pending && user.role === 'EDITOR' && own) actions.push('withdraw');
    const keys = Object.keys(cr.proposedChanges ?? {});
    layout('طلب تغيير لسجل سكان', `<p><a href="#/change-requests">العودة إلى طلبات التغيير</a> · <a href="#/population/${encodeURIComponent(cr.entityId)}">عرض السجل</a></p>
      ${crStatus(cr)}
      <dl class="facts management-details"><div><dt>مقدّم الطلب</dt><dd>${own ? 'أنتِ' : 'مستخدم آخر'}</dd></div>
        <div><dt>نسخة السجل عند الإرسال</dt><dd>${esc(cr.baseVersion)}</dd></div><div><dt>أُنشئ</dt><dd>${esc(cr.createdAt)}</dd></div>
        <div><dt>السبب</dt><dd>${esc(cr.reason ?? 'غير متاح')}</dd></div>
        ${cr.reviewedAt ? `<div><dt>${withdrawn(cr) ? 'تاريخ السحب' : 'تاريخ المراجعة'}</dt><dd>${esc(cr.reviewedAt)}</dd></div>` : ''}
        ${cr.reviewComment && !withdrawn(cr) ? `<div><dt>تعليق المراجِع</dt><dd>${esc(cr.reviewComment)}</dd></div>` : ''}</dl>
      ${recordError ? `<div class="error" role="alert">تعذّر تحميل السجل الحالي: ${esc(recordError.message)}</div>` : ''}
      ${stale && pending ? '<p class="error" role="alert">تغيّر السجل منذ إرسال الطلب (النسخة الحالية مختلفة). الموافقة سترفض على الأرجح بتعارض؛ يمكن رفض الطلب وتقديم طلب جديد على النسخة الحالية.</p>' : ''}
      <div class="table-scroll"><table><caption>القيم الحالية مقابل المقترحة</caption><thead><tr><th>الحقل</th><th>القيمة الحالية</th><th>القيمة المقترحة</th></tr></thead><tbody>
        ${keys.map(key => `<tr><td>${esc(fieldLabel(key))}</td><td>${record ? show(key, record[key]) : 'غير متاح'}</td><td>${show(key, cr.proposedChanges[key])}</td></tr>`).join('')}</tbody></table></div>
      ${actions.length ? `<form class="form" id="crForm"><div class="field"><label for="field-reviewComment">${actions.includes('reject') ? 'تعليق المراجعة (مطلوب للرفض، اختياري للموافقة)' : 'سحب الطلب'}</label>${actions.includes('reject') ? '<textarea class="input" id="field-reviewComment" name="reviewComment" rows="3"></textarea>' : ''}</div>
        <div class="item__actions">${actions.map(action => `<button type="button" class="btn ${action === 'approve' ? 'btn--ok' : 'btn--bad'}" data-mutation data-cr-action="${action}">${{ approve: 'الموافقة وتطبيق التعديل', reject: 'رفض الطلب', withdraw: 'سحب الطلب' }[action]}</button>`).join('')}</div></form>` : ''}
      ${pending && own && canReview(user) ? '<p class="muted">لا يمكنك مراجعة طلب قدّمتِه بنفسك.</p>' : ''}
      <div id="actionMsg" role="status"></div><div id="recovery"></div>`);
    createSourceResolver({ root, scope, request: api });
    const gate = recoveryGate({ root, scope, session, reload, confirm });
    root.querySelectorAll('[data-cr-action]').forEach(button => button.addEventListener('click', async () => {
      const action = button.dataset.crAction;
      if (!current()) return;
      const comment = String(node('field-reviewComment')?.value ?? '').trim();
      if (action === 'reject' && !comment) { node('actionMsg').innerHTML = '<div class="error" role="alert">اكتبي سبب الرفض.</div>'; return; }
      if (comment.length > 5000) { node('actionMsg').innerHTML = '<div class="error" role="alert">الحد الأقصى 5000 حرف.</div>'; return; }
      if (!confirm({ approve: 'الموافقة ستطبّق التعديل على سجل السكان. متابعة؟', reject: 'رفض طلب التغيير؟', withdraw: 'سحب طلب التغيير؟ لا يمكن التراجع.' }[action])) return;
      const body = action === 'withdraw' ? {} : action === 'reject' ? { reviewComment: comment } : comment ? { reviewComment: comment } : {};
      try {
        if (await gate(() => api(`/change-requests/${encodeURIComponent(cr.id)}/${action}`, { method: 'POST', body })) && current()) reload();
      } catch (error) { if (current()) actionError(node('actionMsg'), error, scope); }
    }, { signal: scope.signal }));
  }

  return { populationCreate, populationDetail, changeRequests, changeRequestDetail };
}

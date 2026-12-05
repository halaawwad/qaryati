import { esc, safeUrl, errorBox } from './render.js';
import { statusBadge, L } from './presentation.js';
import { sourceSelectorMarkup, bindSourceSelector } from './source-selector.js';
import { canContribute, canDelete, canEdit, canModerate, editorEditNote } from './permissions.js';
import { bindForm } from './forms.js';
import { ApiError, isCancelled } from './errors.js';
import { latestOnly } from './lifecycle.js';
import { pagedPanel, sourceReference } from './public-data.js';
import { mutationGate, actionError } from './management-actions.js';
import { SOURCE_TYPES, sourceFields, villageFields, nameFields, fieldMarkup, payloadFor, initialVillage } from './management-fields.js';
import { tr, t as translate } from './i18n.js';

export function createManagementPages({ root, scope, request, session, reload, confirm = message => globalThis.confirm(translate(message)) }) {
  const node = id => root.querySelector('#' + id);
  const reads = latestOnly();
  const api = async (path, options = {}) => {
    scope.check(); const result = await request(path, { ...options, signal: scope.signal,
      ...(options.method && options.method !== 'GET' ? {retryAuth:false} : {}) }); scope.check(); return result;
  };
  const layout = (title, content) => { root.innerHTML = `<section class="section"><div class="wrap"><div class="panel"><h1>${esc(title)}</h1>${content}</div></div></section>`; };
  const denied = () => layout('إدارة المحتوى', '<p>هذا الإجراء غير متاح لحسابك.</p><a href="#/login">تسجيل الدخول</a>');
  const validVersion = record => Number.isSafeInteger(record?.version) && record.version > 0;
  const read = async (path, render, retry) => {
    if (!scope.active()) return;
    const current = reads.next();
    layout('جارٍ التحميل…', '<p role="status">يرجى الانتظار</p>');
    try { const result = await api(path); if (current()) await render(result.data); }
    catch (error) {
      if (!scope.active() || !current() || isCancelled(error)) return;
      layout('تعذّر تحميل السجل', errorBox(error) + '<button class="btn" id="readRetry">إعادة المحاولة</button>');
      node('readRetry').onclick = () => { if (scope.active() && current()) return retry(); };
    }
  };
  const recovery = '<div id="recovery"></div>';
  function gateFor(createKind) {
    const identity = session.current?.()?.id ?? session.user()?.id;
    return mutationGate({root,scope,session,onReconcile: () => {
      const box = node('recovery');
      box.innerHTML = createKind
        ? '<p>قد يكون السجل أُنشئ بالفعل. تحققي من الدليل قبل بدء إضافة جديدة. لن نعيد الإرسال تلقائياً.</p><button type="button" class="btn" id="freshRead">التحقق في الدليل</button>'
        : '<p>تعذّر تأكيد الحفظ. أعيدي تحميل السجل للتحقق من البيانات قبل أي إجراء آخر. لن نعيد الإرسال تلقائياً.</p><button type="button" class="btn btn--ghost" id="freshRead">إعادة تحميل البيانات (تجاهل التعديلات)</button>';
      node('freshRead').onclick = () => {
        if (!scope.active() || identity !== (session.current?.()?.id ?? session.user()?.id)) return;
        if (!confirm('مغادرة القيم غير المحفوظة والتحقق من البيانات؟')) return;
        if (createKind) location.hash = '#/' + createKind;
        else reload();
      };
    }});
  }
  const editNote = record => `<p class="muted">${esc(editorEditNote(session.user(), record) || 'التعديل غير متاح لهذا السجل من حسابك حالياً.')}</p>`;
  const actionMarkup = (kind, record) => `${canModerate(session.user(),record,'verify') ? '<button type="button" class="btn btn--ok" data-mutation data-action="verify">توثيق</button>' : ''}${canModerate(session.user(),record,'reject') ? '<button type="button" class="btn btn--bad" data-mutation data-action="reject">رفض</button>' : ''}${canDelete(session.user()) && (kind !== 'sources' || validVersion(record)) ? '<button type="button" class="btn btn--bad" data-mutation data-action="delete">حذف</button>' : ''}`;
  function bindActions(kind, record, gate) {
    root.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', async () => {
      if (!scope.active()) return;
      const action = button.dataset.action;
      if (action === 'delete' ? !canDelete(session.user()) : !canModerate(session.user(),record,action)) return;
      if (action === 'delete' && !confirm(tr(`حذف ${record.title ?? record.nameAr}؟ سيختفي السجل من العرض العام.`, `Delete ${record.title ?? record.nameAr}? The record will disappear from public view.`))) return;
      try {
        const applied = await gate(() => api(`/${kind}/${encodeURIComponent(record.id)}${action === 'delete' ? '' : '/' + action}`, {
          method: action === 'delete' ? 'DELETE' : 'POST',
          ...(kind === 'sources' ? { body: { expectedVersion: record.version } } : action === 'delete' ? {} : { body: { version: record.version } })
        }));
        if (applied) { if (action === 'delete') location.hash = '#/' + kind; else reload(); }
      } catch (error) { actionError(node('manageMsg'), error, scope); }
    }, { signal: scope.signal }));
  }

  async function sources(params = new URLSearchParams()) {
    const sourceType = SOURCE_TYPES.includes(params.get('sourceType')) ? params.get('sourceType') : '';
    const verificationStatus = ['PENDING','VERIFIED','REJECTED'].includes(params.get('verificationStatus')) ? params.get('verificationStatus') : '';
    layout('المصادر', `${canContribute(session.user()) ? '<a class="btn" href="#/sources/new">إضافة مصدر</a>' : ''}
      <form class="filters" id="sourceFilters">
        <label>نوع المصدر<select class="input" name="sourceType"><option value="">جميع الأنواع</option>${SOURCE_TYPES.map(type=>`<option value="${type}" ${type===sourceType?'selected':''}>${esc(L(type))}</option>`).join('')}</select></label>
        <label>حالة المراجعة<select class="input" name="verificationStatus"><option value="">جميع الحالات</option>${['PENDING','VERIFIED','REJECTED'].map(status=>`<option value="${status}" ${status===verificationStatus?'selected':''}>${esc(L(status))}</option>`).join('')}</select></label>
        <button class="btn" type="submit">تطبيق المرشحات</button></form><div id="sourceList"></div>`);
    const form = node('sourceFilters');
    form.addEventListener('submit', event => { event.preventDefault(); if (!scope.active()) return;
      const query = new URLSearchParams();
      for (const key of ['sourceType','verificationStatus']) if (form.elements.namedItem(key).value) query.set(key,form.elements.namedItem(key).value);
      location.hash = '#/sources?' + query;
    }, { signal: scope.signal });
    const query = new URLSearchParams();
    if (sourceType) query.set('sourceType',sourceType); if (verificationStatus) query.set('verificationStatus',verificationStatus);
    await pagedPanel({ box: node('sourceList'), scope, request: api, path: '/sources?' + query, page: Number(params.get('page')) || 1,
      onPage: page => { const state = new URLSearchParams(query); state.set('page',String(page)); globalThis.history?.replaceState(null,'','#/sources?' + state); },
      render: rows => `<div class="items">${rows.map(source=>`<article class="item"><a href="#/source/${encodeURIComponent(source.id)}">${esc(source.title)}</a>${statusBadge(source.verificationStatus)}<span>${esc(L(source.sourceType))} · ${esc(source.year ?? 'السنة غير متاحة')}</span></article>`).join('')}</div>`
    }).load();
  }
  async function sourceDetail(id) {
    return read('/sources/' + encodeURIComponent(id), record => {
      const url = safeUrl(record.url);
      layout(record.title, `<dl class="facts management-details">${[['نوع المصدر',L(record.sourceType)],['المؤلف',record.author],['الناشر',record.publisher],['السنة',record.year],['الاستشهاد',record.citationText],['معرّف المصدر',record.id]].map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value ?? 'غير متاح')}</dd></div>`).join('')}</dl>
        ${statusBadge(record.verificationStatus)}${url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">زيارة المصدر الخارجي</a></p>` : '<p>الرابط الخارجي غير متاح.</p>'}
        ${canEdit(session.user(),record,'sources') && validVersion(record) ? `<a class="btn" href="#/source/${encodeURIComponent(record.id)}/edit">تعديل المصدر</a>` : session.user()?.role === 'EDITOR' ? editNote(record) : ''}
        <div class="item__actions">${actionMarkup('sources',record)}</div><div id="manageMsg" role="status"></div>${recovery}`);
      bindActions('sources',record,gateFor());
    }, () => sourceDetail(id));
  }
  async function editor(kind, record = null) {
    const editing = record !== null, isVillage = kind === 'villages';
    if (!canContribute(session.user())) return denied();
    const allowed = !editing || (canEdit(session.user(),record,kind) && validVersion(record));
    const fields = isVillage ? villageFields : sourceFields;
    const initial = record ? isVillage ? initialVillage(record) : record : {};
    layout(isVillage ? editing ? 'إدارة القرية' : 'إضافة قرية' : editing ? 'تعديل المصدر' : 'إضافة مصدر', `
      <a href="#/${isVillage ? 'villages' : 'sources'}">العودة إلى الدليل</a> · <a href="#/sources" target="_blank" rel="noopener">دليل المصادر</a>
      ${allowed ? `<p>الحقول الاختيارية الفارغة تُحذف قيمها عند التعديل؛ الحقول غير المتغيرة لا تُرسل.</p><form class="form" id="manageForm">${fields.map(field => {
        if (field[0] === 'nameOriginSourceId') return sourceSelectorMarkup(field[0],field[1],record?.nameOriginSource);
        if (isVillage && ['governorateId','localAuthorityId'].includes(field[0])) return `<div class="field"><label for="field-${field[0]}">${field[1]}</label><select class="input" id="field-${field[0]}" name="${field[0]}" ${field[0]==='governorateId'?'required':''}></select></div>`;
        return fieldMarkup(field,initial[field[0]]);
      }).join('')}<div id="referenceMsg" role="status"></div><button class="btn" type="submit" data-mutation>حفظ</button><div id="formMsg"></div></form>` : kind === 'sources' && record.verificationStatus === 'REJECTED' ? '<p>سياسة الخادم لا تسمح بالتعديل المباشر للمصدر المرفوض.</p>' : editNote(record)}
      ${editing ? `<div class="item__actions">${actionMarkup(kind,record)}</div>` : ''}<div id="manageMsg" role="status"></div>${recovery}`);
    const gate = gateFor(editing ? null : kind);
    if (editing) bindActions(kind,record,gate);
    if (!allowed) return;
    let referencesReady = !isVillage;
    const form = node('manageForm');
    bindForm(form,node('formMsg'),scope,values => {
      if (!referencesReady) throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.governorateId',message:'انتظري تحميل المراجع أو أعيدي المحاولة.'}]);
      payloadFor(fields,values,editing?initial:null);
    }, async values => {
      if (editing ? !canEdit(session.user(),record,kind) : !canContribute(session.user())) throw new ApiError(403);
      const body = payloadFor(fields,values,editing?initial:null);
      if (editing) body[isVillage?'version':'expectedVersion'] = record.version;
      let saved;
      const applied = await gate(async () => { saved = (await api('/' + kind + (editing?'/' + encodeURIComponent(record.id):''), {method:editing?'PATCH':'POST',body})).data; });
      if (applied) location.hash = isVillage ? '#/village/' + encodeURIComponent(saved.slug) : '#/source/' + encodeURIComponent(saved.id);
    });
    if (isVillage) {
      bindSourceSelector({root,scope,request:api,name:'nameOriginSourceId',selected:record?.nameOriginSource});
      await bindReferences(form, initial, ready => { referencesReady = ready; });
    }
  }
  async function bindReferences(form, initial, setReady) {
    const governorate = form.elements.namedItem('governorateId'), authority = form.elements.namedItem('localAuthorityId');
    const current = latestOnly();
    const authorities = async (keep = false) => {
      const fresh = current.next(); setReady(false); authority.disabled = true;
      const selected = keep ? initial.localAuthorityId ?? '' : '';
      authority.innerHTML = '<option value="">دون هيئة محلية</option>'; authority.value = '';
      try {
        const result = governorate.value ? await api('/governorates/' + encodeURIComponent(governorate.value) + '/local-authorities') : {data:[]};
        if (!scope.active() || !fresh()) return;
        authority.innerHTML += result.data.map(a=>`<option value="${esc(a.id)}">${esc(a.nameAr)}</option>`).join('');
        if (selected && !result.data.some(a=>a.id===selected)) authority.innerHTML += `<option value="${esc(selected)}">الهيئة الحالية غير متاحة في القائمة</option>`;
        authority.value = selected; authority.disabled = false; setReady(true); node('referenceMsg').innerHTML = '';
      } catch (error) {
        if (!scope.active() || !fresh()) return;
        node('referenceMsg').innerHTML = errorBox(error) + '<button type="button" id="retryAuthorities" class="btn">إعادة تحميل الهيئات</button>';
        node('retryAuthorities').onclick = () => authorities(keep);
      }
    };
    const governors = async () => {
      setReady(false); governorate.disabled = true;
      try {
        const result = await api('/governorates');
        governorate.innerHTML = '<option value="">اختاري المحافظة</option>' + result.data.map(g=>`<option value="${esc(g.id)}">${esc(g.nameAr)}</option>`).join('');
        governorate.value = initial.governorateId ?? ''; governorate.disabled = false; await authorities(true);
      } catch (error) {
        if (!scope.active()) return;
        node('referenceMsg').innerHTML = errorBox(error) + '<button type="button" id="retryGovernors" class="btn">إعادة تحميل المحافظات</button>';
        node('retryGovernors').onclick = governors;
      }
    };
    governorate.addEventListener('change',()=>authorities(),{signal:scope.signal}); await governors();
  }
  async function villageNames(slug) {
    if (!canContribute(session.user())) return denied();
    return read('/villages/' + encodeURIComponent(slug), record => {
      layout(tr('إدارة أسماء ', 'Manage names of ') + record.nameAr, `<a href="#/village/${encodeURIComponent(record.slug)}">العودة للقرية</a>
        <p class="muted">افتحي الاسم لتعديله أو مراجعته بحسب صلاحياتك.</p>
        ${(record.names || []).map(name=>`<div class="item"><a class="item__title" href="#/village/${encodeURIComponent(record.slug)}/name/${encodeURIComponent(name.id)}">${esc(name.name)}</a><span>${esc(L(name.nameType))}</span>${name.verificationStatus ? statusBadge(name.verificationStatus) : ''}${sourceReference(name.source)}${canDelete(session.user())?`<button type="button" class="btn btn--bad" data-mutation data-name-delete="${esc(name.id)}">حذف ${esc(name.name)}</button>`:''}</div>`).join('') || '<p>لا توجد أسماء.</p>'}
        <h2>إضافة اسم</h2><form class="form" id="manageForm">${nameFields.map(f=>f[0]==='sourceId'?sourceSelectorMarkup(f[0],f[1]):fieldMarkup(f,null)).join('')}<button type="submit" class="btn" data-mutation>إضافة الاسم</button><div id="formMsg"></div></form><div id="manageMsg" role="status"></div>${recovery}`);
      const gate = gateFor();
      bindSourceSelector({root,scope,request:api,name:'sourceId'});
      bindForm(node('manageForm'),node('formMsg'),scope,v=>payloadFor(nameFields,v),async values=>{
        if (!canContribute(session.user())) throw new ApiError(403);
        if (await gate(()=>api(`/villages/${encodeURIComponent(record.id)}/names`,{method:'POST',body:payloadFor(nameFields,values)}))) reload();
      });
      root.querySelectorAll('[data-name-delete]').forEach(button=>button.addEventListener('click',async()=>{
        if (!scope.active() || !canDelete(session.user()) || !confirm('حذف هذا الاسم البديل؟')) return;
        try { if (await gate(()=>api(`/villages/${encodeURIComponent(record.id)}/names/${encodeURIComponent(button.dataset.nameDelete)}`,{method:'DELETE'}))) reload(); }
        catch(error) { actionError(node('manageMsg'),error,scope); }
      },{signal:scope.signal}));
    },()=>villageNames(slug));
  }
  const sourceEdit = id => read('/sources/' + encodeURIComponent(id),r=>editor('sources',r),()=>sourceEdit(id));
  return { sources, sourceDetail, sourceCreate:()=>editor('sources'), sourceEdit,
    villageCreate:()=>editor('villages'), villageEdit:slug=>read('/villages/' + encodeURIComponent(slug),r=>editor('villages',r),()=>reload()), villageNames };
}

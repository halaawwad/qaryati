import { CONTENT, contentPayload, contentFieldMarkup, canEditContent, canReviewContent } from './content-fields.js';
import { esc, errorBox } from './render.js';
import { statusBadge, L } from './presentation.js';
import { canContribute, canDelete, editorEditNote } from './permissions.js';
import { bindForm } from './forms.js';
import { recoveryGate, actionError } from './management-actions.js';
import { sourceSelectorMarkup, bindSourceSelector } from './source-selector.js';
import { createSourceResolver } from './source-resolver.js';
import { sourceReference } from './public-data.js';
import { ApiError, isCancelled } from './errors.js';
import { t as translate } from './i18n.js';

export function contentHref(slug,kind,id='new',query=new URLSearchParams(),edit=false) {
  const state = new URLSearchParams(query);state.delete('contentSaved');
  return `#/village/${encodeURIComponent(slug)}/content/${kind}/${encodeURIComponent(id)}${edit?'/edit':''}?${state}`;
}
export function contentReturn(slug,kind,query) {
  const state = new URLSearchParams(query);state.delete('contentSaved');state.set('tab',kind);
  return `#/village/${encodeURIComponent(slug)}?${state}`;
}
export function createContentPages({root,scope,request,session,reload,confirm = message => globalThis.confirm(translate(message))}) {
  const node = id => root.querySelector('#'+id);
  const identity = session.current?.()?.id ?? session.user()?.id;
  const current = () => scope.active() && identity === (session.current?.()?.id ?? session.user()?.id);
  const api = async (path,options={}) => {
    scope.check();if(!current())throw new ApiError(401,'SESSION_CHANGED');
    const result=await request(path,{...options,signal:scope.signal,...(options.method?{retryAuth:false}:{})});
    scope.check();if(!current())throw new ApiError(401,'SESSION_CHANGED');return result;
  };
  const layout = (title,body) => {root.innerHTML=`<section class="section"><div class="wrap"><div class="panel"><h1>${esc(title)}</h1>${body}</div></div></section>`;};
  async function content({slug,kind,id,edit=false,query=new URLSearchParams()}) {
    const config=CONTENT[kind],creating=id==='new';
    if(!config || !current())return;
    layout(config.title,'<p role="status">جارٍ التحميل…</p>');
    const back=contentReturn(slug,kind,query);
    try {
      const village=(await api('/villages/'+encodeURIComponent(slug))).data;
      const record=creating?null:(await api('/'+kind+'/'+encodeURIComponent(id))).data;
      if(record && record.villageId!==village.id)throw new ApiError(404);
      const allowed=creating?canContribute(session.user()):canEditContent(session.user(),record,kind);
      let selected=record?.sourceId?{id:record.sourceId,title:'المصدر الحالي (تعذّر تحميل العنوان)'}:null;
      if((creating||edit)&&allowed&&selected) {
        try {selected=(await api('/sources/'+encodeURIComponent(selected.id))).data;}
        catch(error){if(!current()||isCancelled(error))return;}
      }
      if(!current())return;
      const actions=record?['verify','reject','delete'].filter(action=>action==='delete'?canDelete(session.user()):canReviewContent(session.user(),record,action)):[];
      const form=(creating||edit)&&allowed;
      layout(config.title,`<p><a href="${esc(back)}">العودة إلى سجلات ${esc(village.nameAr)}</a></p>
        ${record?statusBadge(record.verificationStatus):''}
        ${form?`<form class="form" id="contentForm">${config.fields.map(field=>field[0]==='sourceId'
          ?sourceSelectorMarkup('sourceId',config.requiredSource?'المصدر (مطلوب عند الإضافة أو الاستبدال)':'المصدر (اختياري)',selected,config.requiredSource)
          :contentFieldMarkup(field,record?.[field[0]]??(['isMajor','isApproximate'].includes(field[0])?'false':null))).join('')}
          <p class="muted">الحقول الفارغة الاختيارية تُمسح عند تغييرها؛ القيم غير المتغيرة تبقى محفوظة.</p>
          <button type="submit" class="btn" data-mutation>حفظ</button><div id="formMsg" role="status"></div></form>`
          :record?`<dl class="facts management-details">${config.fields.filter(f=>f[0]!=='sourceId').map(([key,label,type])=>`<div><dt>${esc(label)}</dt><dd>${esc(record[key]==null?'غير متاح':type==='enum'?L(String(record[key])):record[key])}</dd></div>`).join('')}</dl>${sourceReference(record.sourceId)}
          ${allowed?`<a class="btn" href="${esc(contentHref(slug,kind,id,query,true))}">تعديل السجل</a>`:canContribute(session.user())?`<p class="muted">${esc(editorEditNote(session.user(),record)||'التعديل غير متاح لهذا السجل من حسابك حالياً.')}</p>`:''}`:'<p>الإضافة متاحة للمساهمين بعد تسجيل الدخول.</p>'}
        <div class="item__actions">${actions.map(action=>`<button type="button" class="btn" data-mutation data-content-action="${action}">${{verify:'توثيق',reject:'رفض',delete:'حذف'}[action]}</button>`).join('')}</div>
        <div id="contentMsg" role="status"></div><div id="recovery"></div>`);
      createSourceResolver({root,scope,request:api});
      const gate=recoveryGate({root,scope,session,reload,confirm,createHref:creating?back:null});
      if(form) {
        bindSourceSelector({root,scope,request:api,name:'sourceId',selected,required:config.requiredSource});
        bindForm(node('contentForm'),node('formMsg'),scope,values=>contentPayload(kind,values,record),async values=>{
          if(!current())return;
          if(creating?!canContribute(session.user()):!canEditContent(session.user(),record,kind))throw new ApiError(403);
          const applied=await gate(()=>api(creating?`/villages/${encodeURIComponent(village.id)}/${kind}`:`/${kind}/${encodeURIComponent(id)}`,
            {method:creating?'POST':'PATCH',body:contentPayload(kind,values,record)}));
          if(applied&&current())location.hash=back+'&contentSaved=1';
        });
      }
      root.querySelectorAll('[data-content-action]').forEach(button=>button.addEventListener('click',async()=>{
        const action=button.dataset.contentAction;
        if(!current() || (action==='delete'?!canDelete(session.user()):!canReviewContent(session.user(),record,action)))return;
        if(action==='delete'&&!confirm('حذف هذا السجل؟ سيختفي من العرض العام.'))return;
        try {
          const applied=await gate(()=>api(`/${kind}/${encodeURIComponent(id)}${action==='delete'?'':'/'+action}`,
            {method:action==='delete'?'DELETE':'POST',...(action==='delete'?{}:{body:{version:record.version}})}));
          if(applied&&current()) {
            if(action==='delete')location.hash=back+'&contentSaved=1';
            else {await reload();}
          }
        } catch(error){if(current())actionError(node('contentMsg'),error,scope);}
      },{signal:scope.signal}));
    } catch(error) {
      if(!current()||isCancelled(error))return;
      layout(config.title,`<a href="${esc(back)}">العودة إلى القائمة</a>${errorBox(error)}<button class="btn" id="contentRetry">إعادة تحميل السجل</button>`);
      node('contentRetry').onclick=()=>{if(current())reload();};
    }
  }
  return {content};
}

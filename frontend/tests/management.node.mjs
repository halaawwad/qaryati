import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createManagementPages } from '../js/management-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { canEdit, canModerate, canManageVillage } from '../js/permissions.js';
import { ApiError } from '../js/errors.js';
import { payloadFor, villageFields, sourceFields, initialVillage } from '../js/management-fields.js';
import { createSourceResolver } from '../js/source-resolver.js';

const ID='00000000-0000-4000-8000-000000000001', GOV='00000000-0000-4000-8000-000000000002';
const SOURCE={id:ID,title:'Source',sourceType:'BOOK',author:'Author',publisher:null,year:2020,url:null,citationText:null,version:7,verificationStatus:'PENDING'};
const VILLAGE={id:ID,slug:'beita',nameAr:'بيتا',governorate:{id:GOV},localAuthority:null,nameOriginSource:null,latitude:0,longitude:35,version:9,verificationStatus:'VERIFIED',names:[]};
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};}
class Element {
  innerHTML='';textContent='';value='';disabled=false;dataset={};attrs={};events={};id='';elements=[];
  addEventListener(type,fn){this.events[type]=fn;}
  fire(type){return this.events[type]?.({preventDefault(){},target:this});}
  setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}focus(){}after(hint){this.hint=hint;}
  querySelectorAll(){return [];}querySelector(){return null;}
  ownerDocument={createElement:()=>new Element()};
}
// Small adapters bind the real form/action handlers; browser layout is tested separately.
function fixture(t, {role='ADMIN',request,confirm=()=>true}={}) {
  const nodes=new Map(),buttons=[],root=new Element();let html='',reloads=0;
  const attr=(tag,key)=>new RegExp('\\b'+key+'="([^"]*)"').exec(tag)?.[1];
  Object.defineProperty(root,'innerHTML',{get:()=>html,set:value=>{
    html=value;nodes.clear();buttons.length=0;
    for(const match of value.matchAll(/<(\w+)\b([^>]*)>/g)) {
      const tag=match[0],id=attr(tag,'id');if(id&&!nodes.has(id)){const el=new Element();el.id=id;nodes.set(id,el);}
      if(match[1]==='button') {const b=id?nodes.get(id):new Element();b.type=attr(tag,'type')||'submit';b.tagName='BUTTON';
        for(const d of tag.matchAll(/data-([\w-]+)(?:="([^"]*)")?/g)) b.dataset[d[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=d[2]??'';
        buttons.push(b);
      }
    }
    for(const match of value.matchAll(/<form[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)) {
      const form=nodes.get(match[1]);form.elements=[];
      for(const input of match[2].matchAll(/<(input|select|textarea)\b[^>]*name="([^"]+)"[^>]*>/g)) {
        const field=new Element();field.name=input[2];field.value=attr(input[0],'value')??'';
        const fieldId=attr(input[0],'id');if(fieldId)nodes.set(fieldId,field);
        form.elements.push(field);
      }
      form.elements.push(...buttons.filter(b=>b.type==='submit'));
      form.elements.namedItem=name=>form.elements.find(e=>e.name===name);
    }
  }});
  root.querySelector=selector=>{
    const id=selector.slice(1);
    if(!nodes.has(id) && [...nodes.values()].some(n=>n.innerHTML.includes('id="'+id+'"'))) nodes.set(id,new Element());
    return nodes.get(id)??null;
  };
  root.querySelectorAll=selector=>buttons.filter(b=>selector==='[data-mutation]'?'mutation' in b.dataset:selector==='[data-action]'?'action' in b.dataset:selector==='[data-name-delete]'?'nameDelete' in b.dataset:false);
  const originalFormData=globalThis.FormData,originalLocation=globalThis.location;
  globalThis.FormData=class {constructor(form){return form.elements.filter(e=>e.name&&!e.disabled).map(e=>[e.name,e.value]);}};
  globalThis.location={hash:''};
  const scope=createScope(),session={user:()=>role?{id:'user',role}:null,current:()=>({id:'session'})};
  const calls=[];
  const pages=createManagementPages({root,scope,session,confirm,reload:()=>reloads++,request:async(path,options)=>{calls.push({path,...options});if(request)return request(path,options);
    if(path==='/governorates')return {data:[{id:GOV,nameAr:'Nablus'}]};
    if(path.endsWith('/local-authorities'))return {data:[]};
    return {data:path.startsWith('/sources')?SOURCE:VILLAGE};
  }});
  t.after(()=>{scope.dispose();globalThis.FormData=originalFormData;globalThis.location=originalLocation;});
  return {root,nodes,buttons,pages,scope,session,calls,reloads:()=>reloads,
    fill(fields){const form=nodes.get('manageForm');for(const field of form.elements)if(field.name)field.value=String(fields[field.name]??'');},
    async submit(){nodes.get('manageForm').fire('submit');await flush();}};
}

test('management routes resolve without changing public village route',()=>{
  for(const [hash,page] of [['#/sources','sources'],['#/sources/new','sourceCreate'],['#/source/id','sourceDetail'],['#/source/id/edit','sourceEdit'],['#/villages/new','villageCreate'],['#/village/beita/edit','villageEdit'],['#/village/beita/names','villageNames']])assert.equal(parseRoute(hash).page,page);
  assert.deepEqual(parseRoute('#/village/beita'),{page:'village',slug:'beita'});
});
test('ownership is never inferred and rejected source editing stays fail-closed',()=>{
  assert.equal(canEdit({id:'user',role:'EDITOR'},SOURCE,'sources'),false);
  assert.equal(canEdit({id:'user',role:'EDITOR'},{...SOURCE,createdById:'user'},'sources'),false,'a creator id is never trusted as ownership');
  assert.equal(canEdit({id:'user',role:'EDITOR'},{...SOURCE,isOwn:true},'sources'),true);
  assert.equal(canEdit({id:'user',role:'EDITOR'},{...SOURCE,isOwn:'true'},'sources'),false);
  assert.equal(canEdit({id:'user',role:'EDITOR'},{...SOURCE,isOwn:true,verificationStatus:'VERIFIED'},'sources'),false);
  assert.equal(canEdit({id:'user',role:'EDITOR'},{...VILLAGE,isOwn:true,verificationStatus:'REJECTED'},'villages'),false);
  assert.equal(canEdit({role:'ADMIN'},{...SOURCE,verificationStatus:'REJECTED'},'sources'),false);
  assert.equal(canEdit({role:'ADMIN'},{...VILLAGE,verificationStatus:'REJECTED'},'villages'),true);
});
test('payload validation preserves zero, pairs coordinates and rejects invalid numbers/URLs',()=>{
  const base={nameAr:'Village',slug:'test',governorateId:GOV};
  assert.deepEqual(payloadFor(villageFields,{...base,latitude:'0',longitude:'0',elevationM:'0'}),{...base,latitude:0,longitude:0,elevationM:0});
  for(const extra of [{latitude:1},{latitude:91,longitude:2},{latitude:1,longitude:181},{areaDunums:0},{elevationM:1.5},{latitude:'Infinity',longitude:1}])assert.throws(()=>payloadFor(villageFields,{...base,...extra}),{status:400});
  assert.throws(()=>payloadFor(sourceFields,{title:'Source',sourceType:'BOOK',url:'https://user:secret@example.test'}),{status:400});
});
test('actual source create form sends only supported fields',async t=>{
  const f=fixture(t);await f.pages.sourceCreate();f.fill({title:'New source',sourceType:'BOOK',year:'2021'});await f.submit();
  assert.deepEqual(f.calls[0].body,{title:'New source',sourceType:'BOOK',year:2021});assert.equal(f.calls[0].method,'POST');assert.equal(location.hash,'#/source/'+ID);
  assert.equal(f.calls[0].retryAuth,false);
});
test('actual source PATCH sends expectedVersion, changed title and explicit null only',async t=>{
  const f=fixture(t);await f.pages.sourceEdit(ID);f.fill({...SOURCE,title:'Changed',author:''});await f.submit();
  assert.deepEqual(f.calls.at(-1).body,{title:'Changed',author:null,expectedVersion:7});assert.equal(f.calls.at(-1).method,'PATCH');
});
for(const kind of ['sources','villages'])for(const action of ['verify','reject'])test(`${kind} ${action} uses the actual version contract`,async t=>{
  const f=fixture(t,{request:async path=>path==='/governorates'?{data:[]}:path.endsWith('/local-authorities')?{data:[]}:{data:kind==='sources'?SOURCE:{...VILLAGE,verificationStatus:'PENDING'}}});await (kind==='sources'?f.pages.sourceDetail(ID):f.pages.villageEdit('beita'));
  await f.buttons.find(b=>b.dataset.action===action).fire('click');
  assert.deepEqual(f.calls.at(-1).body,kind==='sources'?{expectedVersion:7}:{version:9});assert.equal(f.calls.at(-1).path,`/${kind}/${ID}/${action}`);assert.equal(f.reloads(),1);
});
for(const kind of ['sources','villages'])test(`${kind} deletion requires confirmation and the correct body`,async t=>{
  let approved=false;const f=fixture(t,{confirm:()=>approved});await (kind==='sources'?f.pages.sourceDetail(ID):f.pages.villageEdit('beita'));
  const button=f.buttons.find(b=>b.dataset.action==='delete');await button.fire('click');assert.ok(!f.calls.some(c=>c.method==='DELETE'));
  approved=true;await button.fire('click');assert.deepEqual(f.calls.at(-1).body,kind==='sources'?{expectedVersion:7}:undefined);assert.equal(f.calls.at(-1).method,'DELETE');
});
test('actual village creation uses reference selectors and preserves zero coordinates',async t=>{
  const f=fixture(t);await f.pages.villageCreate();f.fill({nameAr:'New',slug:'new',governorateId:GOV,latitude:'0',longitude:'0'});await f.submit();
  assert.ok(f.calls.some(c=>c.path==='/governorates'));assert.match(f.root.innerHTML,/<select[^>]*name="localAuthorityId"/);
  assert.deepEqual(f.calls.at(-1).body,{nameAr:'New',slug:'new',governorateId:GOV,latitude:0,longitude:0});
});
test('actual village PATCH clears coordinates together and omits unchanged source attribution',async t=>{
  const f=fixture(t);await f.pages.villageEdit('beita');f.fill({...initialVillage(VILLAGE),latitude:'',longitude:''});await f.submit();
  assert.deepEqual(f.calls.at(-1).body,{latitude:null,longitude:null,version:9});
});
for(const kind of ['source','village'])test(`${kind} editor cannot infer ownership from DTO`,async t=>{
  const f=fixture(t,{role:'EDITOR'});await (kind==='source'?f.pages.sourceEdit(ID):f.pages.villageEdit('beita'));
  assert.equal(f.nodes.has('manageForm'),false);assert.match(f.root.innerHTML,/التعديل غير متاح|تعذّر تأكيد ملكيتك|لا يعدّلها المحرّر/);assert.doesNotMatch(f.root.innerHTML,/ملكية|طلب تغيير/);assert.ok(!f.calls.some(c=>c.method));
});
test('source reviewer cannot edit rejected source',async t=>{
  const f=fixture(t,{role:'REVIEWER',request:async()=>({data:{...SOURCE,verificationStatus:'REJECTED'}})});await f.pages.sourceEdit(ID);assert.equal(f.nodes.has('manageForm'),false);
});
test('400 field errors attach to actual form controls without losing values',async t=>{
  const f=fixture(t,{request:async()=>{throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.title',message:'Invalid title'}]);}});
  await f.pages.sourceCreate();f.fill({title:'Bad',sourceType:'BOOK'});await f.submit();
  const field=f.nodes.get('manageForm').elements.namedItem('title');assert.equal(field.value,'Bad');assert.equal(field.attrs['aria-invalid'],'true');assert.equal(field.hint.textContent,'Invalid title');
});
for(const failure of [409,0,500,502,503,504,408])test(`write ${failure} locks conflicting actions without automatic retries`,async t=>{
  const gate=deferred();const f=fixture(t,{request:async(path,o)=>{if(o.method){await gate.promise;throw new ApiError(failure);}return {data:SOURCE};}});
  await f.pages.sourceEdit(ID);f.fill({...SOURCE,title:'Changed'});f.nodes.get('manageForm').fire('submit');
  await f.buttons.find(b=>b.dataset.action==='verify').fire('click');assert.equal(f.calls.filter(c=>c.method).length,1);
  gate.resolve();await flush();await f.submit();assert.equal(f.calls.filter(c=>c.method).length,1);assert.equal(f.reloads(),0);
  assert.ok(f.buttons.filter(b=>'mutation' in b.dataset).every(b=>b.disabled));
});
for(const status of [401,403,404,429])test(`action ${status} is visible and never automatically retried`,async t=>{
  const f=fixture(t,{request:async(path,o)=>{if(o.method)throw new ApiError(status);return {data:SOURCE};}});await f.pages.sourceDetail(ID);
  await f.buttons.find(b=>b.dataset.action==='verify').fire('click');assert.equal(f.calls.filter(c=>c.method).length,1);assert.match(f.nodes.get('manageMsg').innerHTML,/role="alert"/);assert.equal(f.reloads(),0);
});
test('cancelled read and successful mutation after session replacement cannot navigate',async t=>{
  const gate=deferred();const f=fixture(t,{request:async()=>{await gate.promise;return {data:SOURCE};}});
  await f.pages.sourceCreate();f.fill({title:'New',sourceType:'BOOK'});f.nodes.get('manageForm').fire('submit');f.session.current=()=>({id:'replacement'});gate.resolve();await flush();assert.equal(location.hash,'');assert.match(f.nodes.get('formMsg').innerHTML,/الجلسة/);
  const another=deferred();const cancelled=fixture(t,{request:()=>another.promise});const pending=cancelled.pages.sourceDetail(ID);cancelled.scope.dispose();const html=cancelled.root.innerHTML;another.resolve({data:SOURCE});await pending;assert.equal(cancelled.root.innerHTML,html);
});
test('alternate names preserve supported creation fields and link to per-name management',async t=>{
  const f=fixture(t);await f.pages.villageNames('beita');f.fill({name:'Old name',language:'ar',nameType:'HISTORICAL',periodFrom:'0',periodTo:'12',sourceId:ID});await f.submit();
  assert.deepEqual(f.calls.at(-1).body,{name:'Old name',language:'ar',nameType:'HISTORICAL',periodFrom:0,periodTo:12,sourceId:ID});assert.match(f.calls.at(-1).path,/\/names$/);assert.match(f.root.innerHTML,/لتعديله أو مراجعته/);assert.ok(!f.buttons.some(b=>b.dataset.action));
});
test('admin name deletion sends no invented version and requires confirmation',async t=>{
  let approved=false;const f=fixture(t,{confirm:()=>approved,request:async()=>({data:{...VILLAGE,names:[{id:ID,name:'Old'}]}})});await f.pages.villageNames('beita');
  const button=f.buttons.find(b=>b.dataset.nameDelete);await button.fire('click');assert.ok(!f.calls.some(c=>c.method));approved=true;await button.fire('click');assert.equal(f.calls.at(-1).method,'DELETE');assert.equal(f.calls.at(-1).body,undefined);
});
test('public source details escape titles and reject unsafe external URLs',async t=>{
  const f=fixture(t,{role:null,request:async()=>({data:{...SOURCE,title:'<script>',url:'javascript:alert(1)'}})});await f.pages.sourceDetail(ID);assert.match(f.root.innerHTML,/&lt;script&gt;/);assert.doesNotMatch(f.root.innerHTML,/href="javascript:/);assert.ok(!f.buttons.some(b=>b.dataset.action));
});
test('source directory preserves supported filters across metadata-driven pages',async t=>{
  const f=fixture(t,{role:null,request:async(path)=>{const page=Number(new URL(path,'http://test').searchParams.get('page'));return {data:[SOURCE],meta:{page,totalPages:3,total:50,hasNextPage:page<3,hasPrevPage:page>1}};}});
  await f.pages.sources(new URLSearchParams('sourceType=BOOK&verificationStatus=VERIFIED&search=unsupported'));
  f.nodes.get('sourceList').onclick({target:{closest:()=>({dataset:{step:'1'}})}});await flush();
  assert.match(f.calls.at(-1).path,/sourceType=BOOK&verificationStatus=VERIFIED&page=2/);assert.doesNotMatch(f.calls.at(-1).path,/search/);
});
test('late local-authority response cannot overwrite a newer governorate selection',async t=>{
  const first=deferred(),second=deferred();
  const f=fixture(t,{request:async path=>{
    if(path==='/governorates')return {data:[{id:GOV,nameAr:'One'},{id:ID,nameAr:'Two'}]};
    return path.includes('/'+GOV+'/')?first.promise:second.promise;
  }});
  await f.pages.villageCreate();const form=f.nodes.get('manageForm'),gov=form.elements.namedItem('governorateId'),authority=form.elements.namedItem('localAuthorityId');
  gov.value=GOV;const old=gov.fire('change');gov.value=ID;const latest=gov.fire('change');
  second.resolve({data:[{id:ID,nameAr:'Current authority'}]});await latest;first.resolve({data:[{id:GOV,nameAr:'Stale authority'}]});await old;
  assert.match(authority.innerHTML,/Current authority/);assert.doesNotMatch(authority.innerHTML,/Stale authority/);
});
test('source title already embedded in a response is reused without a lookup',async()=>{
  const scope=createScope(),known={dataset:{sourceKnownId:'a'},textContent:'Known title'},unknown={dataset:{sourceId:'a'},textContent:'view',isConnected:true};
  let calls=0;await createSourceResolver({root:{querySelectorAll:s=>s==='[data-source-known-id]'?[known]:[unknown]},scope,request:async()=>{calls++;}}).hydrate();
  assert.equal(calls,0);assert.equal(unknown.textContent,'Known title');scope.dispose();
});
for(const clear of [true,false])test(`actual village source selector PATCH ${clear?'clears to null':'preserves unchanged attribution'}`,async t=>{
  const record={...VILLAGE,nameOriginSource:{id:ID,title:'Selected title'}};
  const f=fixture(t,{request:async(path,o)=>{
    if(path==='/governorates')return {data:[{id:GOV,nameAr:'Governorate'}]};
    if(path.endsWith('/local-authorities'))return {data:[]};return {data:record};
  }});
  await f.pages.villageEdit('beita');
  assert.match(f.root.innerHTML,/<select[^>]*name="nameOriginSourceId"/);assert.match(f.root.innerHTML,/Selected title/);
  f.fill({...initialVillage(record),nameAr:'Changed',nameOriginSourceId:clear?'':ID});await f.submit();
  assert.deepEqual(f.calls.at(-1).body,clear?{nameAr:'Changed',nameOriginSourceId:null,version:9}:{nameAr:'Changed',version:9});
  assert.ok(!f.calls.some(c=>c.path.startsWith('/sources')));
});
test('Phase 4 controls render Arabic labels with unchanged enum values',async t=>{
  const f=fixture(t);await f.pages.sourceCreate();assert.match(f.root.innerHTML,/<option value="BOOK"[^>]*>كتاب<\/option>/);
  await f.pages.villageNames('beita');assert.match(f.root.innerHTML,/<option value="HISTORICAL"[^>]*>اسم تاريخي<\/option>/);
  assert.match(f.root.innerHTML,/<select[^>]*name="sourceId"/);
});
test('CHANGE_REQUEST_REQUIRED remains visible and does not invent a submission workflow',async t=>{
  const f=fixture(t,{request:async(path,o)=>{if(o.method)throw new ApiError(403,'CHANGE_REQUEST_REQUIRED');if(path==='/governorates')return {data:[{id:GOV,nameAr:'Governorate'}]};if(path.endsWith('/local-authorities'))return {data:[]};return {data:VILLAGE};}});
  await f.pages.villageEdit('beita');f.fill({...initialVillage(VILLAGE),nameAr:'Changed'});await f.submit();
  assert.match(f.nodes.get('formMsg').innerHTML,/طلب تغيير/);assert.equal(f.calls.filter(c=>c.method).length,1);assert.ok(!f.calls.some(c=>c.path.includes('change-requests')));
});
test('source resolver suppresses updates to detached nodes',async()=>{
  const scope=createScope(),gate=deferred(),node={dataset:{sourceId:'a'},textContent:'view',isConnected:true};
  const pending=createSourceResolver({root:{querySelectorAll:s=>s==='[data-source-id]'?[node]:[]},scope,request:async()=>{await gate.promise;return {data:{title:'old'}};}}).hydrate();
  node.isConnected=false;gate.resolve();await pending;assert.equal(node.textContent,'view');scope.dispose();
});
test('source resolver deduplicates, bounds concurrency/budget, caches titles and ignores cancelled completion',async()=>{
  const scope=createScope(),gates=[],nodes=['a','a','b','c','d'].map(id=>({dataset:{sourceId:id},isConnected:true,textContent:'view'}));let calls=0;
  const resolver=createSourceResolver({root:{querySelectorAll:()=>nodes},scope,budget:3,concurrency:2,request:async path=>{calls++;const gate=deferred();gates.push(gate);await gate.promise;return {data:{title:path}};}});
  const pending=resolver.hydrate();await flush();assert.equal(calls,2);gates[0].resolve();await flush();assert.equal(calls,3);gates[1].resolve();gates[2].resolve();await pending;
  assert.equal(nodes[0].textContent,nodes[1].textContent);assert.equal(nodes[4].textContent,'view');await resolver.hydrate();assert.equal(calls,3);scope.dispose();
  const lateScope=createScope(),gate=deferred(),node={dataset:{sourceId:'late'},isConnected:true,textContent:'view'};
  const late=createSourceResolver({root:{querySelectorAll:()=>[node]},scope:lateScope,request:async()=>{await gate.promise;return {data:{title:'late'}};}}).hydrate();lateScope.dispose();gate.resolve();await late;assert.equal(node.textContent,'view');
});
test('missing source is not presented as a publisher and failed title requests stay bounded',async()=>{
  const scope=createScope(),node={dataset:{sourceId:'deleted'},isConnected:true,textContent:''};let calls=0;
  const resolver=createSourceResolver({root:{querySelectorAll:()=>[node]},scope,request:async()=>{calls++;throw new ApiError(404);}});
  await resolver.hydrate();await resolver.hydrate();assert.equal(calls,1);assert.match(node.textContent,/محذوف أو غير متاح/);scope.dispose();
});

for (const role of [null,'EDITOR','REVIEWER','ADMIN']) for (const status of ['PENDING','VERIFIED','REJECTED']) {
  test('actual source actions and pristine recovery: '+role+' '+status,async t=>{
    const record={...SOURCE,verificationStatus:status};
    const f=fixture(t,{role,request:async()=>({data:record})});await f.pages.sourceDetail(ID);
    assert.equal(f.nodes.get('recovery').innerHTML,'');assert.equal(f.nodes.has('freshRead'),false);
    for(const action of ['verify','reject']) assert.equal(f.buttons.some(b=>b.dataset.action===action),canModerate(role?{role}:null,record,action));
    assert.equal(f.buttons.some(b=>b.dataset.action==='delete'),role==='ADMIN');
    assert.equal(canManageVillage(role?{role}:null,{...VILLAGE,verificationStatus:status}),role==='ADMIN'||role==='REVIEWER');
  });
}
for(const page of ['sourceCreate','sourceEdit','villageCreate','villageEdit','villageNames']) test(page+' has no initial recovery controls',async t=>{
  const f=fixture(t);await f.pages[page](page.startsWith('source')?ID:'beita');
  assert.equal(f.nodes.get('recovery').innerHTML,'');assert.equal(f.nodes.has('freshRead'),false);
});
for(const status of [409,503,408,0]) test('actual edit recovery requires fresh read after '+status,async t=>{
  let version=7,fail=true;
  const f=fixture(t,{request:async(path,o)=>{if(o.method && fail)throw new ApiError(status,'VERSION_CONFLICT',[], 'request-id');return {data:{...SOURCE,version}};}});
  await f.pages.sourceEdit(ID);f.fill({...SOURCE,title:'Changed'});await f.submit();
  assert.match(f.nodes.get('recovery').innerHTML,/freshRead/);assert.equal(f.reloads(),0);
  await f.submit();assert.equal(f.calls.filter(c=>c.method).length,1);
  f.nodes.get('freshRead').onclick();assert.equal(f.reloads(),1);
  version=11;fail=false;await f.pages.sourceEdit(ID);assert.equal(f.nodes.get('recovery').innerHTML,'');
  f.fill({...SOURCE,title:'Confirmed change'});await f.submit();assert.equal(f.calls.at(-1).body.expectedVersion,11);
});
test('ambiguous create recovery navigates to inspection, never resets or replays',async t=>{
  const f=fixture(t,{request:async()=>{throw new ApiError(503);}});await f.pages.sourceCreate();
  f.fill({title:'Maybe created',sourceType:'BOOK'});await f.submit();
  assert.match(f.nodes.get('recovery').innerHTML,/قد يكون السجل/);
  await f.submit();assert.equal(f.calls.length,1);
  f.nodes.get('freshRead').onclick();assert.equal(location.hash,'#/sources');assert.equal(f.reloads(),0);assert.equal(f.calls.length,1);
});
for(const invalidate of ['session','route']) test('recovery cannot navigate after '+invalidate+' replacement',async t=>{
  const f=fixture(t,{request:async()=>{throw new ApiError(503);}});await f.pages.sourceCreate();f.fill({title:'Source',sourceType:'BOOK'});await f.submit();
  if(invalidate==='session')f.session.current=()=>({id:'new'});else f.scope.dispose();
  f.nodes.get('freshRead').onclick();assert.equal(location.hash,'');assert.equal(f.reloads(),0);
});
test('fresh fetch after moderation replaces available actions and version',async t=>{
  let record={...SOURCE};const f=fixture(t,{request:async(path,o)=>{
    if(o.method)record={...record,version:record.version+1,verificationStatus:path.endsWith('/verify')?'VERIFIED':'REJECTED'};
    return {data:record};
  }});
  await f.pages.sourceDetail(ID);await f.buttons.find(b=>b.dataset.action==='verify').fire('click');
  await f.pages.sourceDetail(ID);assert.equal(f.buttons.some(b=>b.dataset.action==='verify'),false);
  await f.buttons.find(b=>b.dataset.action==='reject').fire('click');assert.equal(f.calls.at(-1).body.expectedVersion,8);
  await f.pages.sourceDetail(ID);assert.equal(f.buttons.some(b=>b.dataset.action==='reject'),false);assert.ok(f.buttons.some(b=>b.dataset.action==='verify'));
});
for(const status of [400,403,422]) test('definitive error '+status+' does not expose reconciliation',async t=>{
  const f=fixture(t,{request:async()=>{throw new ApiError(status);}});await f.pages.sourceCreate();f.fill({title:'Source',sourceType:'BOOK'});await f.submit();assert.equal(f.nodes.get('recovery').innerHTML,'');
});
for(const kind of ['source','village'])test(`${kind} editor edits own pending record (isOwn) and PATCHes with its version`,async t=>{
  const record=kind==='source'?{...SOURCE,isOwn:true}:{...VILLAGE,verificationStatus:'PENDING',isOwn:true};
  const f=fixture(t,{role:'EDITOR',request:async(path,o)=>{if(o?.method)return {data:{...record,version:record.version+1}};
    if(path==='/governorates')return {data:[{id:GOV,nameAr:'Nablus'}]};if(path.endsWith('/local-authorities'))return {data:[]};return {data:record};}});
  await (kind==='source'?f.pages.sourceEdit(ID):f.pages.villageEdit('beita'));
  assert.equal(f.nodes.has('manageForm'),true);
  if(kind==='source')f.fill({title:'Mine',sourceType:'BOOK',author:'Author',year:'2020'});else f.fill({...initialVillage(record),nameAr:'Mine'});
  await f.submit();
  const patch=f.calls.filter(c=>c.method==='PATCH');assert.equal(patch.length,1);
  assert.equal(kind==='source'?patch[0].body.expectedVersion:patch[0].body.version,record.version);
  const other=fixture(t,{role:'EDITOR',request:async()=>({data:{...record,isOwn:false}})});
  await (kind==='source'?other.pages.sourceEdit(ID):other.pages.villageEdit('beita'));
  assert.equal(other.nodes.has('manageForm'),false);assert.ok(!other.calls.some(c=>c.method));
});

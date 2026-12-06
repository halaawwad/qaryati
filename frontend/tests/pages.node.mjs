import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createPages } from '../js/pages.js';
import { createAuthPages } from '../js/auth-pages.js';
import { createRouter } from '../js/router.js';
import { createScope } from '../js/lifecycle.js';
import { bindForm } from '../js/forms.js';
import { ApiError } from '../js/errors.js';
import { renderNav } from '../js/navigation.js';
import { createSession } from '../js/session.js';

// Small DOM adapters exercise actual page callbacks without pretending to render HTML.
function deferred() { let resolve; const promise=new Promise(r=>resolve=r);return {promise,resolve}; }
class Element {
  innerHTML='';textContent='';value='';disabled=false;dataset={};attrs=new Map();listeners=new Map();
  classList={toggle(){},add(){},remove(){}};
  addEventListener(type,fn,{signal}={}) {this.listeners.set(type,fn);signal?.addEventListener('abort',()=>this.listeners.delete(type),{once:true});}
  fire(type,event={}) {return this.listeners.get(type)?.({preventDefault(){},target:this,...event});}
  setAttribute(k,v){this.attrs.set(k,v);}removeAttribute(k){this.attrs.delete(k);}focus(){}after(node){this.hint=node;}
  insertAdjacentHTML(_position,html){this.innerHTML+=html;}
}
function root() {
  const nodes=new Map();const result=new Element();
  result.node=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  result.querySelector=selector=>selector==='#nameForm'?null:result.node(selector.slice(1));
  result.querySelectorAll=()=>[];
  const filters=result.node('filters');filters.sort=new Element();filters.search=new Element();filters.governorateId=new Element();
  return result;
}
const village=slug=>({id:slug,slug,nameAr:slug,verificationStatus:'PENDING',names:[]});
function auxiliary(path) {
  if(path.endsWith('/population-growth'))return {data:{records:[],summary:null}};
  if(path.endsWith('/statistics'))return {data:{landmarks:{total:0,byType:[]},facilities:{total:0,byType:[]}}};
  return {data:[],meta:{page:1,limit:20,total:0,totalPages:0,hasNextPage:false,hasPrevPage:false}};
}
const session={user:()=>null};

test('actual router isolates old village completion and aborts previous request signal',async()=>{
  const oldLocation=globalThis.location,oldWindow=globalThis.window;
  globalThis.location={hash:'#/village/old'};globalThis.window={addEventListener(){},removeEventListener(){},scrollTo(){}};
  const gate=deferred();let oldSignal;
  const host={ownerDocument:{createElement:root},replaceChildren(node){this.current=node;},focus(){}};
  const router=createRouter({host,session,onNavigate(){},request:async(path,options)=>{
    if(path==='/villages/old'){oldSignal=options.signal;return gate.promise;}
    if(path==='/villages/new')return {data:village('new')};return auxiliary(path);
  }});
  try {
    const first=router.navigate();globalThis.location.hash='#/village/new';await router.navigate();
    const current=host.current;assert.ok(oldSignal.aborted);gate.resolve({data:village('old')});await first;await flush();
    assert.equal(host.current,current);assert.ok(current.innerHTML.includes('<h1>new</h1>'));assert.ok(!current.innerHTML.includes('<h1>old</h1>'));
  } finally {router.dispose();globalThis.location=oldLocation;globalThis.window=oldWindow;}
});
test('actual tab callbacks ignore stale successful content',async()=>{
  const r=root(),scope=createScope(),old=deferred(),next=deferred();
  const pages=createPages({root:r,scope,session,reload(){},request:async path=>{
    if(path==='/villages/beita')return {data:village('beita')};
    if(path.includes('/landmarks?'))return old.promise;
    if(path.includes('/heritage?'))return next.promise;
    return auxiliary(path);
  }});
  await pages.village('beita');
  const pending=r.node('tabs').fire('click',{target:{dataset:{tab:'heritage'}}});
  next.resolve({meta:{page:1,totalPages:1,total:1},data:[{id:'new',name:'new heritage',category:'CRAFT',verificationStatus:'PENDING'}]});await pending;
  old.resolve({meta:{page:1,totalPages:1,total:1},data:[{id:'old',nameAr:'old landmark',landmarkType:'OTHER',verificationStatus:'PENDING'}]});await flush();
  assert.ok(r.node('tabBody').innerHTML.includes('new heritage'));assert.ok(!r.node('tabBody').innerHTML.includes('old landmark'));scope.dispose();
});
test('actual directory callbacks cannot replace newer search view',async()=>{
  const old=root(),current=root(),scope=createScope(),newScope=createScope(),gate=deferred();
  const first=createPages({root:old,scope,session,request:async path=>path.startsWith('/villages?')?gate.promise:{data:[]}}).villages(new URLSearchParams('search=old'));
  scope.dispose();
  await createPages({root:current,scope:newScope,session,request:async path=>path.startsWith('/villages?')?{data:[{...village('new'),governorate:{}}],meta:{total:1,totalPages:1}}:{data:[]}}).villages(new URLSearchParams('search=new'));
  gate.resolve({data:[village('old')],meta:{total:1,totalPages:1}});await first;
  assert.ok(current.node('list').innerHTML.includes('new'));assert.ok(!current.node('list').innerHTML.includes('old'));newScope.dispose();
});
test('late governorate initialization preserves user choice',async()=>{
  const prior=globalThis.location;globalThis.location={hash:''};
  const r=root(),scope=createScope(),gate=deferred();
  try {
    await createPages({root:r,scope,session,request:async path=>path==='/governorates'?gate.promise:{data:[],meta:{total:0,totalPages:0}}}).villages(new URLSearchParams('governorateId=original'));
    const form=r.node('filters');form.governorateId.value='changed';form.governorateId.fire('change');
    gate.resolve({data:[{id:'original',nameAr:'Original'},{id:'changed',nameAr:'Changed'}]});await flush();
    assert.equal(form.governorateId.value,'changed');assert.ok(globalThis.location.hash.includes('governorateId=changed'));
  } finally {scope.dispose();globalThis.location=prior;}
});
test('directory navigation before governorate initialization retains URL filter',async()=>{
  const prior=globalThis.location;globalThis.location={hash:''};const r=root(),scope=createScope(),gate=deferred();
  try {
    await createPages({root:r,scope,session,request:async path=>path==='/governorates'?gate.promise:{data:[],meta:{total:0,totalPages:0}}}).villages(new URLSearchParams('governorateId=original'));
    r.node('filters').sort.fire('change');assert.ok(globalThis.location.hash.includes('governorateId=original'));
  } finally {scope.dispose();gate.resolve({data:[]});await flush();globalThis.location=prior;}
});
test('form binding disables duplicates, restores controls and attaches accessible field errors',async()=>{
  const NativeFormData=globalThis.FormData;
  globalThis.FormData=class {constructor(form){return Object.entries(form.values);}};
  const form=new Element(),message=new Element(),scope=createScope(),gate=deferred();
  const input=new Element(),button=new Element();button.tagName='BUTTON';button.type='submit';button.textContent='Submit';
  form.id='form';form.values={name:'Valid',language:'ar',nameType:'FORMER'};form.elements=[input,button];form.elements.namedItem=name=>name==='name'?input:null;
  form.querySelectorAll=()=>[];form.querySelector=()=>input;form.ownerDocument={createElement:()=>new Element()};
  let calls=0;
  try {
    bindForm(form,message,scope,'name',async()=>{calls++;await gate.promise;throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.name',message:'Required'}],'request-1');});
    form.fire('submit');form.fire('submit');assert.equal(calls,1);assert.ok(button.disabled);assert.equal(form.attrs.get('aria-busy'),'true');
    gate.resolve();await flush();
    assert.equal(button.disabled,false);assert.equal(button.textContent,'Submit');assert.equal(input.attrs.get('aria-invalid'),'true');assert.equal(input.hint.textContent,'Required');assert.ok(message.innerHTML.includes('request-1'));
    scope.dispose();assert.ok(!form.listeners.has('submit'));
  } finally {globalThis.FormData=NativeFormData;scope.dispose();}
});
test('both actual auth pages render and bind their existing forms',()=>{
  const r=root(),scope=createScope();const form=r.node('f');form.elements=[];
  const pages=createAuthPages({root:r,scope,session,request(){}});
  pages.login();assert.ok(r.innerHTML.includes('current-password'));assert.ok(form.listeners.has('submit'));
  pages.register();assert.ok(r.innerHTML.includes('new-password'));assert.ok(r.innerHTML.includes('72'));scope.dispose();
});
test('late registration completion cannot log in over a newer session',async()=>{
  const NativeFormData=globalThis.FormData;
  globalThis.FormData=class {constructor(form){return Object.entries(form.values);}};
  const r=root(),scope=createScope(),gate=deferred(),form=r.node('f');let id='original',logins=0;
  form.id='f';form.values={fullName:'Test',email:'test@example.test',password:'synthetic-password'};
  form.elements=[];form.querySelectorAll=()=>[];form.querySelector=()=>null;
  try {
    createAuthPages({root:r,scope,request:()=>gate.promise,session:{current:()=>({id}),login:async()=>{logins++;}}}).register();
    form.fire('submit');id='newer-session';gate.resolve({user:{}});await flush();
    assert.equal(logins,0);assert.ok(r.node('msg').innerHTML.includes('تغيّرت الجلسة'));
  } finally {scope.dispose();globalThis.FormData=NativeFormData;}
});

for (const outcome of ['success','conflict','network','cancel','forbidden']) test(`actual tab moderation: one write, explicit recovery: ${outcome}`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const previousDocument=globalThis.document,notice=new Element();globalThis.document={getElementById:()=>notice};
  const r=root(),scope=createScope(),gate=deferred();let calls=0,reloads=0,requestSignal;
  const reviewer={user:()=>({id:'r',role:'REVIEWER'}),current:()=>({id:'s'})};
  const button=act=>{const b=new Element();b.dataset={review:'landmarks/item-1',act,version:'7',field:'version'};b.closest=()=>b;return b;};
  const verify=button('verify'),reject=button('reject'),other=button('verify');other.dataset.review='landmarks/item-2';
  r.querySelectorAll=selector=>selector==='[data-review]'?[verify,reject,other]:[];
  try {
    const guest=createScope();
    await createPages({root:r,scope:guest,session,reload(){},request:async(p,o)=>{if(o.method)calls++;return p==='/villages/beita'?{data:village('beita')}:auxiliary(p);}}).village('beita');
    await r.onclick({target:verify});assert.equal(calls,0,'guests never post');guest.dispose();
    await createPages({root:r,scope,session:reviewer,reload:()=>reloads++,request:async(path,options)=>{
      if(options.method==='POST'){
        calls++;requestSignal=options.signal;assert.equal(path,'/landmarks/item-1/verify');assert.deepEqual(options.body,{version:7});assert.equal(options.retryAuth,false);await gate.promise;
        if(outcome==='conflict')throw new ApiError(409,'VERSION_CONFLICT');
        if(outcome==='network')throw new ApiError();
        if(outcome==='forbidden')throw new ApiError(403,'FORBIDDEN');
        return {data:{}};
      }
      return path==='/villages/beita'?{data:village('beita')}:auxiliary(path);
    }}).village('beita');
    const handler=r.onclick,pending=handler({target:verify});
    assert.equal(verify.disabled,true);assert.equal(reject.disabled,true);assert.equal(other.disabled,false);
    await handler({target:reject});await handler({target:verify});assert.equal(calls,1);
    if(outcome==='cancel')scope.dispose();
    gate.resolve();await pending;
    assert.equal(calls,1);
    const locked=outcome==='conflict'||outcome==='network';
    assert.equal(verify.disabled,locked);assert.equal(reject.disabled,locked);
    if(outcome==='success'){assert.equal(reloads,1);assert.ok(notice.textContent);}
    else assert.equal(reloads,0,'no automatic reload or replay after a failure');
    if(outcome==='cancel')assert.equal(requestSignal.aborted,true);
    if(locked){
      assert.match(r.node('tabRecovery').innerHTML,/لن نعيد الإرسال تلقائياً/);
      await handler({target:verify});assert.equal(calls,1,'locked row is never re-posted');
      r.node('tabFreshRead').onclick();assert.equal(reloads,1,'explicit fresh read');
    }
    if(outcome==='forbidden'){assert.ok(r.node('tabReviewMsg').innerHTML);assert.equal(r.node('tabRecovery').innerHTML,'');}
  } finally {scope.dispose();globalThis.document=previousDocument;}
});

for(const replacement of ['none','login','failed-login'])test(`actual logout navigation ignores obsolete completion: ${replacement}`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const previousDocument=globalThis.document,previousLocation=globalThis.location;
  const elements={nav:new Element(),logout:new Element(),toast:new Element()},gate=deferred(),started=deferred();let attempts=0;
  globalThis.document={getElementById:id=>elements[id]};globalThis.location={hash:'#/villages'};
  const auth=createSession({locks:null,uuid:()=>String(++attempts),transport:async path=>{
    if(path==='/auth/logout'){started.resolve();await gate.promise;return null;}
    if(replacement==='failed-login'&&attempts>1)throw new ApiError(401,'INVALID_CREDENTIALS');
    return {accessToken:'synthetic-access',refreshToken:'synthetic-refresh',user:{fullName:'Test',role:'EDITOR'}};
  }});
  try {
    await auth.login({});renderNav(auth);const pending=elements.logout.fire('click');await started.promise;
    assert.equal(auth.current(),null); // Local logout precedes server revocation.
    if(replacement==='login')await auth.login({});
    if(replacement==='failed-login')await assert.rejects(auth.login({}));
    globalThis.location.hash='#/about';gate.resolve();await pending;
    if(replacement==='none'){assert.equal(globalThis.location.hash,'#/');assert.ok(elements.toast.textContent.includes('تم تسجيل الخروج'));}
    else {assert.equal(globalThis.location.hash,'#/about');assert.equal(elements.toast.textContent,'');}
  } finally {auth.dispose();globalThis.document=previousDocument;globalThis.location=previousLocation;}
});


test('home renders zero, total and verified labels independently of failed sources', async () => {
  const r=root(),scope=createScope(); let fail=true;
  const pages=createPages({root:r,scope,session,request:async path=>{
    if(path.startsWith('/sources')) { if(fail) throw Error('source unavailable'); return {meta:{total:3}}; }
    if(path==='/governorates') return {data:[]};
    return {data:[],meta:{total:path.includes('VERIFIED')?0:150}};
  }});
  await pages.home();
  assert.match(r.innerHTML,/قرية مسجّلة/);assert.match(r.innerHTML,/مصدر مسجّل/);assert.doesNotMatch(r.innerHTML,/2017–2026|مصدر معتمد/);
  assert.equal(r.node('verifiedCount').innerHTML,Number(0).toLocaleString('ar-PS'));
  assert.equal(r.node('villageCount').innerHTML,Number(150).toLocaleString('ar-PS'));
  assert.match(r.node('sourceCount').innerHTML,/source unavailable/);
  fail=false;r.node('sourceCount').onclick({target:{closest:()=>({})}});await flush();
  assert.equal(r.node('sourceCount').innerHTML,Number(3).toLocaleString('ar-PS'));scope.dispose();
});

test('actual village page exposes later pages for each content module and all population values', async () => {
  const r=root(),scope=createScope(),paths=[];
  await createPages({root:r,scope,session,request:async path=>{
    paths.push(path);
    if(path==='/villages/beita')return {data:village('beita')};
    if(path.includes('?') && !path.includes('/nearby')) {
      const page=Number(new URL(path,'http://test').searchParams.get('page'));
      return {data:[{id:'item-'+page,name:'row-'+page,title:'row-'+page,nameAr:'row-'+page,sourceId:'source-1',referenceYear:2020,population:0}],meta:{page,limit:20,total:121,totalPages:7,hasNextPage:page<7,hasPrevPage:page>1}};
    }
    return auxiliary(path);
  }}).village('beita');await flush();
  for(const key of ['landmarks','heritage','economy','facilities','events']) {
    await r.node('tabs').fire('click',{target:{dataset:{tab:key}}});
    for(let page=2;page<=7;page++) {r.node('tabBody').onclick({target:{closest:()=>({dataset:{step:'1'},disabled:false})}});await flush();}
    assert.match(r.node('tabBody').innerHTML,/row-7/);
    assert.ok(paths.some(path=>path.includes('/'+key+'?page=7&limit=20')));
  }
  for(let page=2;page<=7;page++){r.node('populationRecords').onclick({target:{closest:()=>({dataset:{step:'1'},disabled:false})}});await flush();}
  assert.ok(paths.some(path=>path.includes('population-records?includeAll=true&sort=referenceYear&order=asc&page=7&limit=20')));
  assert.match(r.innerHTML,/role="tablist"/);assert.match(r.innerHTML,/role="tabpanel"/);
  assert.match(r.node('populationRecords').innerHTML,/<caption>/);scope.dispose();
});

test('growth failure is visible independently of population records and supports retry',async()=>{
  const r=root(),scope=createScope();let attempts=0;
  await createPages({root:r,scope,session,request:async path=>{
    if(path==='/villages/beita')return {data:village('beita')};
    if(path.endsWith('/population-growth')) {attempts++;throw Error('growth unavailable');}
    return auxiliary(path);
  }}).village('beita');await flush();
  assert.match(r.node('growth').innerHTML,/growth unavailable/);
  assert.match(r.node('populationRecords').innerHTML,/لا توجد سجلات/);
  r.node('growth').onclick({target:{closest:()=>({})}});await flush();assert.equal(attempts,2);scope.dispose();
});

test('keyboard tabs activate endpoints and expose selection without stale rendering',async()=>{
  const r=root(),scope=createScope(),paths=[];
  const buttons=['landmarks','heritage','economy','facilities','events'].map(key=>{const b=new Element();b.dataset.tab=key;return b;});
  r.querySelectorAll=selector=>selector==='#tabs button'?buttons:[];
  await createPages({root:r,scope,session,request:async path=>{paths.push(path);return path==='/villages/beita'?{data:village('beita')}:auxiliary(path);}}).village('beita');
  r.node('tabs').fire('keydown',{key:'End'});await flush();
  assert.equal(buttons[4].attrs.get('aria-selected'),'true');assert.equal(buttons[0].attrs.get('tabindex'),'-1');
  assert.equal(r.node('tabBody').attrs.get('aria-labelledby'),'tab-events');assert.ok(paths.some(p=>p.includes('/events?')));scope.dispose();
});

test('names and recorded nearby are complete without coordinates; statistics errors remain visible',async()=>{
  const r=root(),scope=createScope(),paths=[];
  await createPages({root:r,scope,session,request:async path=>{
    paths.push(path);
    if(path==='/villages/beita')return {data:{...village('beita'),names:Array.from({length:105},(_,i)=>({name:'name-'+i,periodFrom:0,source:{title:'Document'}}))}};
    if(path.endsWith('/statistics'))throw Error('statistics unavailable');
    if(path.endsWith('/nearby'))return {data:Array.from({length:12},(_,i)=>({placeName:'place-'+i,relation:'NEAR',distanceKm:0}))};
    return auxiliary(path);
  }}).village('beita');await flush();
  assert.match(r.node('names').innerHTML,/name-104/);assert.match(r.node('names').innerHTML,/Document/);assert.match(r.node('names').innerHTML,/0–/);
  assert.match(r.node('nearby').innerHTML,/place-11/);assert.match(r.node('statsBody').innerHTML,/statistics unavailable/);assert.match(r.node('statsBody').innerHTML,/data-retry/);
  assert.ok(!paths.some(p=>p.includes('radiusKm')));scope.dispose();
});

test('village URL restoration keeps tab and population pages plus unrelated query state',async()=>{
  const oldLocation=globalThis.location,oldHistory=globalThis.history;
  globalThis.location={hash:'#/village/beita?tab=events&contentPage=6&populationPage=7&keep=yes'};
  globalThis.history={replaceState(_state,_title,hash){globalThis.location.hash=hash;}};
  const r=root(),scope=createScope(),paths=[];
  try {
    await createPages({root:r,scope,session,request:async path=>{
      paths.push(path);if(path==='/villages/beita')return {data:village('beita')};
      if(path.includes('page=')){const page=Number(new URL(path,'http://test').searchParams.get('page'));return {data:[],meta:{page,totalPages:8,total:160,hasPrevPage:true,hasNextPage:true}};}
      return auxiliary(path);
    }}).village('beita');await flush();
    assert.ok(paths.some(p=>p.includes('/events?page=6&limit=20')));
    assert.ok(paths.some(p=>p.includes('population-records?')&&p.includes('page=7')));
    const params=new URLSearchParams(location.hash.split('?')[1]);assert.equal(params.get('keep'),'yes');assert.equal(params.get('populationPage'),'7');assert.equal(params.get('contentPage'),'6');
  } finally {scope.dispose();globalThis.location=oldLocation;globalThis.history=oldHistory;}
});


for (const outcome of ['failure','cancel']) test('stale village detail cannot replace newer content: '+outcome,async()=>{
  const r=root(),scope=createScope(),gate=deferred();
  const pending=createPages({root:r,scope,session,request:async()=>{await gate.promise;throw outcome==='cancel'?Object.assign(Error('cancelled'),{name:'AbortError'}):Error('late failure');}}).village('old');
  scope.dispose();r.innerHTML='new route';gate.resolve();await pending;
  assert.equal(r.innerHTML,'new route');
});

test('cancelled village detail does not render an error or retry while scope is active',async()=>{
  const r=root(),scope=createScope(),gate=deferred();
  const pending=createPages({root:r,scope,session,request:async()=>{await gate.promise;throw Object.assign(Error('cancelled'),{name:'AbortError'});}}).village('old');
  r.innerHTML='newer content';gate.resolve();await pending;
  assert.equal(r.innerHTML,'newer content');assert.equal(r.node('retryVillage').onclick,undefined);scope.dispose();
});

test('village retry and overlapping detail attempts respect lifecycle and latest request',async()=>{
  const r=root(),scope=createScope(),gate=deferred();let calls=0;
  const pages=createPages({root:r,scope,session,request:async path=>{
    if(path==='/villages/old'){calls++;if(calls===1)throw Error('retryable');await gate.promise;throw Error('late retry failure');}
    return path==='/villages/new'?{data:village('new')}:auxiliary(path);
  }});
  await pages.village('old');const retry=r.node('retryVillage').onclick;const pending=retry();
  await pages.village('new');await flush();const html=r.innerHTML;
  gate.resolve();await pending;assert.equal(r.innerHTML,html);
  await retry();assert.equal(calls,2);
  scope.dispose();r.innerHTML='another route';await pages.village('old');assert.equal(r.innerHTML,'another route');assert.equal(calls,2);
});

test('recorded nearby DTO renders linked villages, named places and null versus zero distance',async()=>{
  const r=root(),scope=createScope();
  await createPages({root:r,scope,session,request:async path=>{
    if(path==='/villages/beita')return {data:village('beita')};
    if(path.endsWith('/nearby'))return {data:[
      {placeName:'Stored name',placeType:'VILLAGE',relation:'NEARBY',distanceKm:0,village:{id:'linked-id',slug:'linked-village',nameAr:'Linked village',nameEn:null}},
      {placeName:'Named <place>',placeType:'CITY',relation:'NEARBY',distanceKm:null,village:null}
    ]};return auxiliary(path);
  }}).village('beita');await flush();const html=r.node('nearby').innerHTML;
  assert.ok(html.includes('href="#/village/linked-village" data-user-content>Linked village'));assert.match(html,/Named &lt;place&gt;/);
  assert.ok(html.includes(Number(0).toLocaleString('ar-PS')+' كم'));assert.match(html,/المسافة غير متاحة/);assert.doesNotMatch(html,/— كم|undefined|null/);assert.equal((html.match(/<a /g)||[]).length,1);scope.dispose();
});

for(const role of [null,'EDITOR','REVIEWER','ADMIN'])for(const status of ['PENDING','VERIFIED','REJECTED'])test('public village action visibility '+role+' '+status,async()=>{
  const r=root(),scope=createScope();
  try {
    await createPages({root:r,scope,session:{user:()=>role?{role,id:'user'}:null},reload(){},request:async path=>path==='/villages/beita'?{data:{...village('beita'),version:9,verificationStatus:status}}:auxiliary(path)}).village('beita');
    const review=role==='ADMIN'||role==='REVIEWER';
    assert.equal(r.innerHTML.includes('data-act="verify"'),review&&status!=='VERIFIED');
    assert.equal(r.innerHTML.includes('data-act="reject"'),review&&status!=='REJECTED');
    assert.equal(r.innerHTML.includes('#/village/beita/edit'),review);
    assert.equal(r.innerHTML.includes('#/village/beita/names'),Boolean(role));
    assert.doesNotMatch(r.innerHTML,/change-requests|createdById/);
    assert.equal(r.node('villageRecovery').innerHTML,'');
  } finally {scope.dispose();}
});

test('actual village moderation locks both actions after conflict and never replays',async()=>{
  const r=root(),scope=createScope(),pending=deferred();let writes=0,reloads=0;
  const buttons=['verify','reject'].map(act=>{const b=new Element();b.dataset={review:'villages/beita',act,version:'9',field:'version'};b.closest=()=>b;return b;});
  r.querySelectorAll=s=>s==='[data-mutation]'?buttons:[];
  try {
    await createPages({root:r,scope,session:{user:()=>({role:'ADMIN',id:'admin'})},reload:()=>reloads++,request:async(path,o)=>{
      if(o.method){writes++;assert.equal(o.retryAuth,false);await pending.promise;throw new ApiError(409);}
      return path==='/villages/beita'?{data:{...village('beita'),version:9}}:auxiliary(path);
    }}).village('beita');
    const first=r.onclick({target:buttons[0]});await r.onclick({target:buttons[1]});assert.equal(writes,1);assert.ok(buttons.every(b=>b.disabled));
    pending.resolve();await first;assert.equal(reloads,0);assert.match(r.node('villageRecovery').innerHTML,/villageFreshRead/);
    await r.onclick({target:buttons[1]});assert.equal(writes,1);assert.ok(buttons.every(b=>b.disabled));
    r.node('villageFreshRead').onclick();assert.equal(reloads,1);
  } finally {scope.dispose();}
});
test('village map loads further landmark/facility pages only on explicit click, capped per kind',async()=>{
  const r=root(),scope=createScope(),calls=[];
  const pageOf=(path,total)=>{const n=Number(new URLSearchParams(path.split('?')[1]).get('page'));return {data:[{id:'x'+n,latitude:32+n/100,longitude:35,nameAr:'m'+n,name:'f'+n}],meta:{page:n,limit:100,total,totalPages:Math.ceil(total/100),hasNextPage:n*100<total,hasPrevPage:n>1}};};
  try {
    await createPages({root:r,scope,session,reload(){},request:async path=>{calls.push(path);
      if(path==='/villages/beita')return {data:{...village('beita'),latitude:32,longitude:35}};
      if(path.includes('/landmarks?limit=100'))return pageOf(path,900);
      if(path.includes('/facilities?limit=100'))return pageOf(path,50);
      return auxiliary(path);}}).village('beita');
    await flush();await flush();
    const mapCalls=()=>calls.filter(p=>/\/(landmarks|facilities)\?limit=100/.test(p));
    assert.deepEqual(mapCalls(),['/villages/beita/landmarks?limit=100&page=1','/villages/beita/facilities?limit=100&page=1']);
    for(let i=0;i<6;i++){const b=r.node('mapLoadMore');if(!r.node('villageMapMore').innerHTML.includes('mapLoadMore'))break;await b.onclick();await flush();}
    assert.equal(mapCalls().filter(p=>p.includes('landmarks')).length,5,'capped at five pages');
    assert.equal(mapCalls().filter(p=>p.includes('facilities')).length,1,'no request for a kind without more pages');
    assert.match(r.node('villageMapMore').innerHTML,/الحد الأعلى/);
  } finally {scope.dispose();}
});

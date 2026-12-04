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
  return {data:[]};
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
  next.resolve({data:[{id:'new',name:'new heritage',category:'CRAFT',verificationStatus:'PENDING'}]});await pending;
  old.resolve({data:[{id:'old',nameAr:'old landmark',landmarkType:'OTHER',verificationStatus:'PENDING'}]});await flush();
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

for (const outcome of ['success','conflict','network','cancel']) test(`actual moderation handler locks both entity actions: ${outcome}`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const previousDocument=globalThis.document,notice=new Element();globalThis.document={getElementById:()=>notice};
  const r=root(),scope=createScope(),gate=deferred();let calls=0,reloads=0,requestSignal;
  const button=act=>{const b=new Element();b.dataset={review:'landmarks/item-1',act,version:'7',field:'version'};b.closest=()=>b;return b;};
  const verify=button('verify'),reject=button('reject'),other=button('verify');other.dataset.review='landmarks/item-2';
  r.querySelectorAll=selector=>selector==='[data-review]'?[verify,reject,other]:[];
  try {
    await createPages({root:r,scope,session,reload:()=>reloads++,request:async(path,options)=>{
      if(options.method==='POST'){
        calls++;requestSignal=options.signal;assert.equal(path,'/landmarks/item-1/verify');assert.deepEqual(options.body,{version:7});await gate.promise;
        if(outcome==='conflict')throw new ApiError(409,'VERSION_CONFLICT');
        if(outcome==='network')throw new ApiError();
        return {data:{}};
      }
      return path==='/villages/beita'?{data:village('beita')}:auxiliary(path);
    }}).village('beita');
    const handler=r.onclick,pending=handler({target:verify});
    assert.equal(verify.disabled,true);assert.equal(reject.disabled,true);assert.equal(other.disabled,false);
    await handler({target:reject});await handler({target:verify});assert.equal(calls,1);
    if(outcome==='cancel')scope.dispose();
    gate.resolve();await pending;
    assert.equal(calls,1);assert.equal(verify.disabled,false);assert.equal(reject.disabled,false);
    if(outcome==='cancel'){assert.equal(requestSignal.aborted,true);assert.equal(reloads,0);assert.equal(notice.textContent,'');}
    else {assert.equal(reloads,1);assert.ok(notice.textContent);}
    if(outcome==='conflict')assert.ok(notice.textContent.includes('تغيّر السجل'));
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

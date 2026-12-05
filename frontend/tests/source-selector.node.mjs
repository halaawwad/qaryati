import test from 'node:test';
import assert from 'node:assert/strict';
import { createScope } from '../js/lifecycle.js';
import { sourceSelectorMarkup, bindSourceSelector } from '../js/source-selector.js';
import { mutationGate } from '../js/management-actions.js';
import { ApiError } from '../js/errors.js';
import { createApi } from '../js/api.js';

const deferred = () => {let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};};
function setup(request,selected=null) {
  const scope=createScope(),nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',disabled:false,textContent:'',events:{},attrs:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){this.events[k]=fn;}});return nodes.get(id);};
  const root={querySelector:selector=>node(selector.slice(1))};
  const selector=bindSourceSelector({root,scope,request,name:'sourceId',selected});
  return {scope,selector,node,select:node('field-sourceId'),status:node('source-status-sourceId')};
}
const response=(page,data,totalPages=3)=>({data,meta:{page,totalPages,total:totalPages*20,hasPrevPage:page>1,hasNextPage:page<totalPages}});
test('source selector waits for explicit browsing, pages without search and preserves selected title/ID',async()=>{
  const paths=[];const f=setup(async path=>{paths.push(path);return response(paths.length,[{id:'other',title:'Other',sourceType:'BOOK',verificationStatus:'VERIFIED'}]);},{id:'selected',title:'Existing'});
  assert.equal(paths.length,0);assert.equal(f.select.value,'selected');await f.node('source-browse-sourceId').events.click();
  assert.match(f.select.innerHTML,/Existing/);assert.match(f.select.innerHTML,/كتاب · موثّق/);assert.equal(f.select.value,'selected');
  await f.node('source-next-sourceId').events.click();assert.deepEqual(paths,['/sources?page=1&limit=20','/sources?page=2&limit=20']);assert.equal(f.select.value,'selected');f.scope.dispose();
});
test('selection submits IDs and clearing during a pending page cannot be undone',async()=>{
  const gate=deferred();const f=setup(()=>gate.promise,{id:'old',title:'Old'});
  const pending=f.selector.load();f.select.value='';f.select.events.change();gate.resolve(response(1,[{id:'new',title:'New'}]));await pending;
  assert.equal(f.select.value,'');f.select.value='new';f.select.events.change();await f.selector.load();assert.equal(f.select.value,'new');f.scope.dispose();
});
test('stale source pages cannot overwrite a newer page or selection',async()=>{
  const old=deferred(),next=deferred();const f=setup(path=>path.includes('page=1&')?old.promise:next.promise);
  const first=f.selector.load(1),second=f.selector.load(2);next.resolve(response(2,[{id:'new',title:'New'}]));await second;
  f.select.value='new';f.select.events.change();old.resolve(response(1,[{id:'old',title:'Old'}]));await first;
  assert.equal(f.select.value,'new');assert.doesNotMatch(f.select.innerHTML,/Old/);f.scope.dispose();
});
test('empty source catalogue retains current selection without page-one-of-zero text',async()=>{
  const f=setup(async()=>response(1,[],0),{id:'deleted',title:'Previously selected'});await f.selector.load();assert.equal(f.select.value,'deleted');assert.match(f.status.innerHTML,/لا توجد مصادر/);assert.doesNotMatch(f.status.innerHTML,/صفحة [0-9٠-٩]/);f.scope.dispose();
});
test('source failures preserve selection and support explicit retry only',async()=>{
  let calls=0;const f=setup(async()=>{if(++calls===1)throw new ApiError(503);return response(1,[{id:'a',title:'Recovered'}]);},{id:'old',title:'Old'});
  await f.selector.load();assert.equal(calls,1);assert.equal(f.select.value,'old');assert.match(f.status.innerHTML,/role="alert"/);assert.equal(f.node('source-browse-sourceId').disabled,false);
  await f.node('source-browse-sourceId').events.click();assert.equal(calls,2);assert.match(f.select.innerHTML,/Recovered/);f.scope.dispose();
});
test('cancelled source response leaves disposed controls unchanged',async()=>{
  const gate=deferred(),f=setup(()=>gate.promise);const pending=f.selector.load();f.scope.dispose();const html=f.select.innerHTML;
  gate.resolve(response(1,[{id:'late',title:'Late'}]));await pending;assert.equal(f.select.innerHTML,html);
});
test('source selector escapes titles and deduplicates page options',async()=>{
  assert.match(sourceSelectorMarkup('sourceId','Source',{id:'a',title:'<unsafe>'}),/&lt;unsafe&gt;/);
  const f=setup(async()=>response(1,[{id:'a',title:'One'},{id:'a',title:'Duplicate'}]));await f.selector.load();assert.equal((f.select.innerHTML.match(/value="a"/g)||[]).length,1);f.scope.dispose();
});
function mutationFixture() {
  const scope=createScope(),controls=[{disabled:false,dataset:{}},{disabled:false,dataset:{}}];let identity='old';
  const session={user:()=>({id:'user'}),current:()=>({id:identity})};
  return {scope,controls,setIdentity:value=>identity=value,gate:mutationGate({scope,session,root:{querySelectorAll:()=>controls}})};
}
for(const error of [new ApiError(0,'TIMEOUT'),new ApiError(0),new ApiError(500),new ApiError(503),new ApiError(409)])test(`ambiguous ${error.code}/${error.status} remains locked until a new gate is created by fresh read`,async()=>{
  const f=mutationFixture();let calls=0;await assert.rejects(f.gate(async()=>{calls++;throw error;}));await assert.rejects(f.gate(async()=>calls++),{status:409});assert.equal(calls,1);assert.ok(f.controls.every(b=>b.disabled&&b.dataset.mutationLocked==='true'));f.scope.dispose();
});
for(const status of [400,401,403,404,429])test(`definitive ${status} permits a corrected explicit attempt`,async()=>{
  const f=mutationFixture();await assert.rejects(f.gate(async()=>{throw new ApiError(status);}));assert.ok(f.controls.every(b=>!b.disabled));assert.equal(await f.gate(async()=>{}),true);f.scope.dispose();
});
for(const outcome of ['success','failure','cancel'])test(`session/cancellation race ${outcome} never succeeds or unlocks`,async()=>{
  const f=mutationFixture(),gate=deferred();const pending=f.gate(async()=>{await gate.promise;if(outcome==='failure')throw new ApiError(403);});
  if(outcome==='cancel')f.scope.dispose();else f.setIdentity('new');gate.resolve();await assert.rejects(pending);assert.ok(f.controls.every(b=>b.disabled));f.scope.dispose();
});
test('session replaced before submit cannot send the old form',async()=>{
  const f=mutationFixture();f.setIdentity('new');let calls=0;await assert.rejects(f.gate(async()=>calls++),{code:'SESSION_CHANGED'});assert.equal(calls,0);assert.ok(f.controls.every(b=>b.disabled));f.scope.dispose();
});
test('management mutation opt-out prevents even a definitive 401 automatic replay',async()=>{
  let writes=0,refreshes=0;
  const api=createApi(async()=>{writes++;throw new ApiError(401);},{current:()=>({id:'session',accessToken:'synthetic'}),refresh:async()=>{refreshes++;}});
  await assert.rejects(api('/sources',{method:'POST',body:{},retryAuth:false}),{status:401});assert.equal(writes,1);assert.equal(refreshes,0);
});

test('the blank source option follows the interface language (the select is excluded from page translation)', async t2 => {
  const { applyLang } = await import('../js/i18n.js');
  const doc = { documentElement: {} };
  t2.after(() => applyLang(doc, 'ar'));
  assert.match(sourceSelectorMarkup('sourceId', 'Source', null, true), /<option value="">اختيار مصدر<\/option>/);
  applyLang(doc, 'en');
  assert.match(sourceSelectorMarkup('sourceId', 'Source', null, true), /<option value="">Choose a source<\/option>/);
  assert.match(sourceSelectorMarkup('sourceId', 'Source', null), /<option value="">No source<\/option>/);
});

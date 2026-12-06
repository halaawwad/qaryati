import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createNamesPages, namePayload, canEditName, canReviewName } from '../js/names-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const VID='00000000-0000-4000-8000-0000000000aa', NID='00000000-0000-4000-8000-0000000000bb', SID='00000000-0000-4000-8000-0000000000cc';
const NAME={id:NID,name:'Bayta',language:'en',nameType:'TRANSLITERATION',periodFrom:null,periodTo:0,verificationStatus:'PENDING',version:2,source:{id:SID,title:'Book'}};
const village=name=>({id:VID,slug:'beita',nameAr:'بيتا',names:name?[name]:[]});
const values=(n,over={})=>({name:n.name,language:n.language,nameType:n.nameType,periodFrom:n.periodFrom==null?'':String(n.periodFrom),periodTo:n.periodTo==null?'':String(n.periodTo),sourceId:n.source?.id??'',...over});

function fixture(t,{role='REVIEWER',name=NAME,request,confirm=()=>true}={}) {
  const dom=domFixture(),calls=[],scope=createScope();let reloads=0;
  const pages=createNamesPages({root:dom.root,scope,confirm,reload:()=>{reloads++;},session:{user:()=>role?{id:'u',role}:null,current:()=>({id:'s'})},request:async(path,o={})=>{
    calls.push({path,...o});if(request){const r=await request(path,o);if(r!==undefined)return r;}
    if(o.method)return {data:{...name,version:name.version+1}};
    if(path.startsWith('/sources'))return path.includes('?')?{data:[],meta:{page:1,totalPages:0,total:0}}:{data:{id:SID,title:'Book'}};
    return {data:village(name)};
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,calls,reloads:()=>reloads,writes:()=>calls.filter(c=>c.method),open:()=>pages.villageName({slug:'beita',nameId:NID})};
}
const click=async(f,a)=>{await f.buttons.find(b=>b.dataset.nameAction===a).fire('click');await flush();await flush();};

test('name route resolves without capturing the names list route',()=>{
  assert.deepEqual(parseRoute(`#/village/beita/name/${NID}`),{page:'villageName',params:{slug:'beita',nameId:NID}});
  assert.equal(parseRoute('#/village/beita/names').page,'villageNames');
});
test('payload sends only changes plus version; clears with explicit null; keeps zero',()=>{
  assert.deepEqual(namePayload(values(NAME,{name:'Baita'}),NAME),{name:'Baita',version:2});
  assert.deepEqual(namePayload(values(NAME,{sourceId:''}),NAME),{sourceId:null,version:2});
  assert.deepEqual(namePayload(values(NAME,{periodFrom:'0'}),NAME),{periodFrom:0,version:2});
  assert.throws(()=>namePayload(values(NAME),NAME),{status:400});
  assert.throws(()=>namePayload(values(NAME,{periodFrom:'5',periodTo:'1'}),NAME),{status:400});
});
test('permission hints: editors never inferred as owners; moderation follows status',()=>{
  assert.equal(canEditName({id:'u',role:'EDITOR'},NAME),false);
  assert.equal(canEditName({role:'REVIEWER'},NAME),true);
  assert.equal(canEditName({role:'REVIEWER'},{...NAME,version:undefined}),false,'pre-change DTO without version fails closed');
  assert.equal(canReviewName({role:'REVIEWER'},{...NAME,verificationStatus:'VERIFIED'},'verify'),false);
  assert.equal(canReviewName({role:'REVIEWER'},{...NAME,verificationStatus:'VERIFIED'},'reject'),true);
  assert.equal(canReviewName({role:'EDITOR'},NAME,'verify'),false);
});
test('reviewer edit PATCHes the village name with version and reloads',async t=>{
  const f=fixture(t);await f.open();await flush();
  f.fill('nameEditForm',values(NAME,{name:'Baita'}));await f.submit('nameEditForm');
  assert.deepEqual(f.writes()[0],{path:`/villages/${VID}/names/${NID}`,method:'PATCH',body:{name:'Baita',version:2},signal:f.writes()[0].signal,retryAuth:false});
  assert.equal(f.reloads(),1);
});
test('verify and reject send version; a conflict locks actions and offers a fresh read',async t=>{
  const f=fixture(t);await f.open();await flush();await click(f,'verify');
  assert.deepEqual(f.writes()[0].body,{version:2});assert.equal(f.writes()[0].path,`/villages/${VID}/names/${NID}/verify`);
  const g=fixture(t,{request:(p,o)=>{if(o.method)throw new ApiError(409,'VERSION_CONFLICT');}});
  await g.open();await flush();await click(g,'reject');await click(g,'verify');
  assert.equal(g.writes().length,1);assert.match(g.nodes.get('recovery').innerHTML,/إعادة تحميل/);assert.equal(g.reloads(),0);
});
test('status badge shown; editors and guests see no edit form or moderation',async t=>{
  for(const role of ['EDITOR',null]){const f=fixture(t,{role});await f.open();await flush();
    assert.match(f.root.innerHTML,/badge--PENDING/);assert.ok(!f.root.innerHTML.includes('nameEditForm'));assert.ok(!f.buttons.some(b=>b.dataset.nameAction));}
});
test('admin delete confirms and returns to the names list; missing name is reported',async t=>{
  const f=fixture(t,{role:'ADMIN'});await f.open();await flush();await click(f,'delete');
  assert.equal(f.writes()[0].method,'DELETE');assert.equal(f.writes()[0].body,undefined);assert.equal(location.hash,'#/village/beita/names');
  const g=fixture(t,{name:null});await g.open();await flush();assert.match(g.root.innerHTML,/غير موجود/);
});
test('editor edits own pending alternate name with its version; isOwn false or verified shows no form',async t=>{
  const f=fixture(t,{role:'EDITOR',name:{...NAME,isOwn:true}});await f.open();await flush();
  f.fill('nameEditForm',values(NAME,{name:'Bayta2'}));await f.submit('nameEditForm');
  assert.equal(f.writes()[0].method,'PATCH');assert.deepEqual(f.writes()[0].body,{name:'Bayta2',version:2});
  for(const [name,reason] of [[{...NAME,isOwn:false},/مستخدمٌ آخر/],[{...NAME,isOwn:true,verificationStatus:'VERIFIED'},/تمت مراجعتها/]]){
    const g=fixture(t,{role:'EDITOR',name});await g.open();await flush();
    assert.ok(!g.root.innerHTML.includes('nameEditForm'));assert.match(g.root.innerHTML,reason);assert.equal(g.writes().length,0);
  }
});

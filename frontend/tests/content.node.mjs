import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createContentPages, contentHref, contentReturn } from '../js/content-pages.js';
import { CONTENT, contentPayload, canEditContent, canReviewContent } from '../js/content-fields.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const VID='00000000-0000-4000-8000-0000000000aa', RID='00000000-0000-4000-8000-0000000000bb', SID='00000000-0000-4000-8000-0000000000cc';
const VILLAGE={id:VID,slug:'beita',nameAr:'بيتا'};
const RECORDS={
  events:{id:RID,villageId:VID,title:'Event',description:null,eventYear:0,eventDate:null,isApproximate:false,category:null,sourceId:null,verificationStatus:'PENDING',version:3},
  landmarks:{id:RID,villageId:VID,nameAr:'معلم',nameEn:null,landmarkType:'SPRING',description:'d',latitude:0,longitude:0,sourceId:SID,verificationStatus:'PENDING',version:4},
  heritage:{id:RID,villageId:VID,name:'H',category:'FOOD',description:null,sourceId:null,verificationStatus:'VERIFIED',version:2},
  economy:{id:RID,villageId:VID,name:'Olive',category:'CROP',description:null,isMajor:false,asOfYear:null,sourceId:SID,verificationStatus:'REJECTED',version:5},
  facilities:{id:RID,villageId:VID,name:'School',facilityType:'SCHOOL',description:null,latitude:null,longitude:null,asOfYear:2020,sourceId:SID,verificationStatus:'PENDING',version:6},
};
const form = (kind, record, over={}) => {
  const values={};
  for (const [key] of CONTENT[kind].fields) values[key]=record?.[key]==null?(['isMajor','isApproximate'].includes(key)?'false':''):String(record[key]);
  return {...values,...over};
};

function fixture(t,{role='REVIEWER',kind='events',record=RECORDS[kind],request,confirm=()=>true}={}) {
  const dom=domFixture(), calls=[]; let reloads=0;
  const scope=createScope(), session={user:()=>role?{id:'user',role}:null,current:()=>({id:'session'})};
  const pages=createContentPages({root:dom.root,scope,session,confirm,reload:async()=>{reloads++;},request:async(path,options={})=>{
    calls.push({path,...options});
    if(request){const r=await request(path,options);if(r!==undefined)return r;}
    if(path.startsWith('/villages/')&&!options.method)return {data:VILLAGE};
    if(path.startsWith('/sources/'))return {data:{id:SID,title:'Source title'}};
    if(path.startsWith('/sources'))return {data:[],meta:{page:1,totalPages:0,total:0}};
    if(!options.method)return {data:record};
    return {data:{...(record??{id:RID}),version:(record?.version??0)+1}};
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,scope,calls,reloads:()=>reloads,open:(id=RID,edit=false)=>pages.content({slug:'beita',kind,id,edit,query:new URLSearchParams('tab='+kind+'&contentPage=2')})};
}

test('content routes resolve every module, edit and new, without capturing other village routes',()=>{
  for (const kind of Object.keys(CONTENT)) {
    assert.deepEqual({...parseRoute(`#/village/beita/content/${kind}/new`).params,query:undefined},{slug:'beita',kind,id:'new',edit:false,query:undefined});
    assert.equal(parseRoute(`#/village/beita/content/${kind}/${RID}/edit`).params.edit,true);
  }
  assert.equal(parseRoute('#/village/beita/content/events/new/edit').page,'notFound');
  assert.equal(parseRoute('#/village/beita/content/users/x').page,'notFound');
  assert.deepEqual(parseRoute('#/village/beita'),{page:'village',slug:'beita'});
});
test('content links keep list state but never carry a stale saved flag',()=>{
  const q=new URLSearchParams('tab=events&contentPage=3&contentSaved=1');
  assert.equal(contentHref('beita','events','new',q),'#/village/beita/content/events/new?tab=events&contentPage=3');
  assert.equal(contentReturn('beita','heritage',q),'#/village/beita?tab=heritage&contentPage=3');
});
test('create payloads match backend schemas and preserve zero/false',()=>{
  assert.deepEqual(contentPayload('events',form('events',null,{title:'T',eventYear:'0'})),{title:'T',eventYear:0,isApproximate:false});
  assert.deepEqual(contentPayload('landmarks',form('landmarks',null,{nameAr:'N',landmarkType:'SPRING',latitude:'0',longitude:'0',sourceId:SID})),{nameAr:'N',landmarkType:'SPRING',latitude:0,longitude:0,sourceId:SID});
  assert.deepEqual(contentPayload('economy',form('economy',null,{name:'N',category:'CROP',isMajor:'false',asOfYear:'0',sourceId:SID})),{name:'N',category:'CROP',isMajor:false,asOfYear:0,sourceId:SID});
  assert.deepEqual(contentPayload('heritage',form('heritage',null,{name:'N',category:'FOOD'})),{name:'N',category:'FOOD'});
});
test('required sources are enforced on create and can never be cleared on edit',()=>{
  for (const kind of ['landmarks','economy','facilities']) {
    assert.equal(CONTENT[kind].requiredSource,true);
    assert.throws(()=>contentPayload(kind,form(kind,null,{nameAr:'N',name:'N',landmarkType:'SPRING',category:'CROP',facilityType:'SCHOOL'})),e=>e.details.some(d=>d.field==='body.sourceId'));
    assert.throws(()=>contentPayload(kind,form(kind,RECORDS[kind],{sourceId:''})),e=>e.details.some(d=>d.field==='body.sourceId'));
  }
  assert.ok(!CONTENT.events.requiredSource && !CONTENT.heritage.requiredSource);
});
test('edit payload sends only changes, explicit nulls and the version field',()=>{
  assert.deepEqual(contentPayload('events',form('events',RECORDS.events,{description:'new'}),RECORDS.events),{description:'new',version:3});
  assert.deepEqual(contentPayload('economy',form('economy',RECORDS.economy,{isMajor:'true'}),RECORDS.economy),{isMajor:true,version:5});
  assert.deepEqual(contentPayload('facilities',form('facilities',RECORDS.facilities,{asOfYear:''}),RECORDS.facilities),{asOfYear:null,version:6});
  assert.deepEqual(contentPayload('landmarks',form('landmarks',RECORDS.landmarks,{latitude:'',longitude:''}),RECORDS.landmarks),{latitude:null,longitude:null,version:4});
  assert.throws(()=>contentPayload('landmarks',form('landmarks',RECORDS.landmarks),RECORDS.landmarks),{status:400});
  assert.throws(()=>contentPayload('landmarks',form('landmarks',RECORDS.landmarks,{latitude:''}),RECORDS.landmarks),{status:400});
});
test('event dates and year ranges are validated before sending',()=>{
  const base=form('events',null,{title:'T'});
  assert.deepEqual(contentPayload('events',{...base,eventDate:'2024-02-29T10:00:00Z'}).eventDate,'2024-02-29T10:00:00Z');
  for (const eventDate of ['2023-02-29T10:00:00Z','2024-01-01','not a date'])assert.throws(()=>contentPayload('events',{...base,eventDate}),{status:400});
  assert.throws(()=>contentPayload('events',{...base,eventYear:'2147483648'}),{status:400});
  assert.throws(()=>contentPayload('events',{...base,title:'x'.repeat(201)}),{status:400});
});
test('ownership is never inferred for editors; reviewers need a writable version',()=>{
  assert.equal(canEditContent({id:'user',role:'EDITOR'},RECORDS.events,'events'),false);
  assert.equal(canEditContent({id:'user',role:'REVIEWER'},RECORDS.events,'events'),true);
  assert.equal(canEditContent({id:'user',role:'REVIEWER'},{...RECORDS.events,version:2147483647},'events'),false);
  assert.equal(canReviewContent({role:'REVIEWER'},RECORDS.heritage,'verify'),false);
  assert.equal(canReviewContent({role:'REVIEWER'},RECORDS.heritage,'reject'),true);
  assert.equal(canReviewContent({role:'EDITOR'},RECORDS.events,'verify'),false);
});
test('actual create form posts to the village collection and returns to the list',async t=>{
  const f=fixture(t,{kind:'heritage',record:null});
  await f.open('new');await flush();
  f.fill('contentForm',{name:'Bread',category:'FOOD',description:'',sourceId:''});await f.submit('contentForm');
  const post=f.calls.find(c=>c.method==='POST');
  assert.equal(post.path,`/villages/${VID}/heritage`);assert.deepEqual(post.body,{name:'Bread',category:'FOOD'});assert.equal(post.retryAuth,false);
  assert.equal(location.hash,'#/village/beita?tab=heritage&contentPage=2&contentSaved=1');
});
test('actual edit form PATCHes the resource with version and refuses another write after success',async t=>{
  const f=fixture(t,{kind:'events'});
  await f.open(RID,true);await flush();
  f.fill('contentForm',{...form('events',RECORDS.events),title:'Renamed'});await f.submit('contentForm');
  const patch=f.calls.filter(c=>c.method==='PATCH');
  assert.equal(patch.length,1);assert.equal(patch[0].path,`/events/${RID}`);assert.deepEqual(patch[0].body,{title:'Renamed',version:3});
  await f.submit('contentForm');assert.equal(f.calls.filter(c=>c.method==='PATCH').length,1);
});
test('ambiguous create failure is never replayed and points to list inspection',async t=>{
  const f=fixture(t,{kind:'heritage',record:null,request:(p,o)=>{if(o.method)throw new ApiError(0,'TIMEOUT');}});
  await f.open('new');await flush();
  f.fill('contentForm',{name:'Bread',category:'FOOD'});await f.submit('contentForm');await f.submit('contentForm');
  assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  assert.match(f.nodes.get('recovery').innerHTML,/التحقق في القائمة/);
});
test('reviewer verify sends version, conflict locks actions and shows recovery',async t=>{
  let fail=false;
  const f=fixture(t,{kind:'events',request:(p,o)=>{if(o.method&&fail)throw new ApiError(409,'VERSION_CONFLICT');}});
  await f.open();await flush();
  const verify=f.buttons.find(b=>b.dataset.contentAction==='verify');
  assert.ok(!f.buttons.some(b=>b.dataset.contentAction==='delete'),'delete is admin-only');
  await verify.fire('click');await flush();
  assert.deepEqual(f.calls.find(c=>c.method==='POST'),{path:`/events/${RID}/verify`,method:'POST',body:{version:3},signal:f.scope.signal,retryAuth:false});
  assert.equal(f.reloads(),1);
  const g=fixture(t,{kind:'events',request:(p,o)=>{if(o.method)throw new ApiError(409,'VERSION_CONFLICT');}});
  await g.open();await flush();
  await g.buttons.find(b=>b.dataset.contentAction==='reject').fire('click');await flush();
  assert.match(g.nodes.get('recovery').innerHTML,/إعادة تحميل/);assert.equal(g.reloads(),0);
  void fail;
});
test('admin delete requires confirmation and uses DELETE without body',async t=>{
  let asked=0;
  const f=fixture(t,{role:'ADMIN',kind:'facilities',confirm:()=>(asked++,false)});
  await f.open();await flush();
  await f.buttons.find(b=>b.dataset.contentAction==='delete').fire('click');await flush();
  assert.equal(asked,1);assert.ok(!f.calls.some(c=>c.method==='DELETE'));
  const g=fixture(t,{role:'ADMIN',kind:'facilities'});
  await g.open();await flush();
  await g.buttons.find(b=>b.dataset.contentAction==='delete').fire('click');await flush();
  const del=g.calls.find(c=>c.method==='DELETE');assert.equal(del.path,`/facilities/${RID}`);assert.equal(del.body,undefined);
});
test('record from another village is reported as not found; guests see no form',async t=>{
  const f=fixture(t,{kind:'events',record:{...RECORDS.events,villageId:SID}});
  await f.open();await flush();
  assert.match(f.root.innerHTML,/السجل غير موجود/);
  const g=fixture(t,{role:null,kind:'events'});
  await g.open(RID,true);await flush();
  assert.ok(!g.root.innerHTML.includes('contentForm'));assert.ok(!g.buttons.some(b=>b.dataset.contentAction));
});
test('values render escaped in record details',async t=>{
  const f=fixture(t,{role:null,kind:'events',record:{...RECORDS.events,title:'<img src=x onerror=alert(1)>'}});
  await f.open();await flush();
  assert.ok(!f.root.innerHTML.includes('<img src=x'));assert.ok(f.root.innerHTML.includes('&lt;img'));
});
test('editor edits own pending record via isOwn; another user\'s or a reviewed record shows a reason, never a form',async t=>{
  const own=fixture(t,{role:'EDITOR',kind:'events',record:{...RECORDS.events,isOwn:true}});
  await own.open(RID,true);await flush();
  own.fill('contentForm',{...form('events',RECORDS.events),title:'Mine'});await own.submit('contentForm');
  const patch=own.calls.filter(c=>c.method==='PATCH');
  assert.equal(patch.length,1);assert.deepEqual(patch[0].body,{title:'Mine',version:3});
  assert.ok(!JSON.stringify(own.calls).includes('createdById'));
  for(const [record,reason] of [[{...RECORDS.events,isOwn:false},/مستخدمٌ آخر/],[{...RECORDS.events},/تعذّر تأكيد ملكيتك/],[{...RECORDS.heritage,isOwn:true},/تمت مراجعتها/]]){
    const f=fixture(t,{role:'EDITOR',kind:record===RECORDS.heritage||record.category==='FOOD'?'heritage':'events',record});
    await f.open(RID);await flush();
    assert.ok(!f.root.innerHTML.includes('id="contentForm"'));assert.match(f.root.innerHTML,reason);
    await f.open(RID,true);await flush();
    assert.ok(!f.calls.some(c=>c.method));
  }
});

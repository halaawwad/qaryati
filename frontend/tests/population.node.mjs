import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createPopulationPages, populationChanges, canEditPopulation, canProposePopulation, canModeratePopulation } from '../js/population-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const VID='00000000-0000-4000-8000-0000000000aa', PID='00000000-0000-4000-8000-0000000000bb', SID='00000000-0000-4000-8000-0000000000cc', OTHER='00000000-0000-4000-8000-0000000000dd', CRID='00000000-0000-4000-8000-0000000000ee';
const RECORD={id:PID,villageId:VID,population:1200,referenceYear:2017,referenceDate:null,sourceId:SID,isEstimate:false,isPreferred:false,needsReview:false,notes:null,verificationStatus:'VERIFIED',version:4};
const VILLAGE={id:VID,slug:'beita',nameAr:'بيتا'};
const CR={id:CRID,entityType:'PopulationRecord',entityId:PID,baseVersion:4,proposedChanges:{population:1300},reason:null,status:'PENDING',requestedById:'editor',reviewedById:null,reviewComment:null,createdAt:'2026-01-01T00:00:00.000Z',reviewedAt:null};
const values=(record,over={})=>({population:String(record?.population??''),referenceYear:String(record?.referenceYear??''),referenceDate:record?.referenceDate??'',isEstimate:String(record?.isEstimate??false),notes:record?.notes??'',sourceId:record?.sourceId??'',...over});

function fixture(t,{role='REVIEWER',id='user',record=RECORD,cr=CR,preferred=null,request,confirm=()=>true}={}) {
  const dom=domFixture(),calls=[];let reloads=0;
  const scope=createScope(),session={user:()=>role?{id,role}:null,current:()=>({id:'session'})};
  const pages=createPopulationPages({root:dom.root,scope,session,confirm,reload:async()=>{reloads++;},request:async(path,options={})=>{
    calls.push({path,...options});
    if(request){const r=await request(path,options);if(r!==undefined)return r;}
    if(options.method==='POST'&&path==='/change-requests')return {data:{...cr,id:CRID}};
    if(options.method)return {data:{...record,id:record?.id??PID}};
    if(path.startsWith('/villages/')&&path.includes('/population-records'))return {data:preferred?[preferred]:[],meta:{page:1,totalPages:preferred?1:0,total:preferred?1:0}};
    if(path.startsWith('/villages/'))return {data:VILLAGE};
    if(path.startsWith('/population-records/'))return {data:record};
    if(path.startsWith('/sources/'))return {data:{id:SID,title:'Census'}};
    if(path.startsWith('/sources'))return {data:[],meta:{page:1,totalPages:0,total:0}};
    if(path.startsWith('/change-requests/'))return {data:cr};
    if(path.startsWith('/change-requests'))return {data:[cr],meta:{page:1,totalPages:1,total:1,hasNextPage:false,hasPrevPage:false}};
    throw new Error('unexpected '+path);
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,scope,calls,reloads:()=>reloads,writes:()=>calls.filter(c=>c.method)};
}
const click=async(f,key,value)=>{await f.buttons.find(b=>b.dataset[key]===value).fire('click');await flush();await flush();};

test('population and change-request routes resolve',()=>{
  assert.deepEqual(parseRoute('#/village/beita/population/new'),{page:'populationCreate',slug:'beita'});
  assert.deepEqual(parseRoute('#/population/'+PID),{page:'populationDetail',slug:PID});
  assert.deepEqual(parseRoute('#/change-request/'+CRID),{page:'changeRequestDetail',slug:CRID});
  assert.equal(parseRoute('#/change-requests?status=PENDING').page,'change-requests');
  assert.equal(parseRoute('#/population/'+PID+'/x').page,'notFound');
});
test('population payload: required source, ranges, false booleans and explicit null clearing',()=>{
  assert.deepEqual(populationChanges(values(null,{population:'1',referenceYear:'1800',sourceId:SID})),{population:1,referenceYear:1800,isEstimate:false,sourceId:SID});
  assert.throws(()=>populationChanges(values(null,{population:'5',referenceYear:'2000'})),e=>e.details.some(d=>d.field==='body.sourceId'));
  for(const over of [{population:'0'},{population:'1.5'},{referenceYear:'1799'},{referenceYear:'2101'},{referenceDate:'2017-02-30T00:00:00Z'}])
    assert.throws(()=>populationChanges(values(null,{population:'5',referenceYear:'2000',sourceId:SID,...over})),{status:400});
  const withNotes={...RECORD,notes:'old',referenceDate:'2017-12-01T00:00:00.000Z'};
  assert.deepEqual(populationChanges(values(withNotes,{notes:'',referenceDate:''}),withNotes),{notes:null,referenceDate:null});
  assert.deepEqual(populationChanges(values(RECORD,{isEstimate:'true'}),RECORD),{isEstimate:true});
  assert.throws(()=>populationChanges(values(RECORD),RECORD),{status:400});
  assert.throws(()=>populationChanges(values(RECORD,{sourceId:''}),RECORD),{status:400});
});
test('permission hints follow the service rules without inferring ownership',()=>{
  assert.equal(canEditPopulation({id:'e',role:'EDITOR'},{...RECORD,verificationStatus:'PENDING'}),false);
  assert.equal(canEditPopulation({id:'e',role:'EDITOR'},{...RECORD,verificationStatus:'PENDING',createdById:'e'}),false,'creator ids are never trusted');
  assert.equal(canEditPopulation({id:'e',role:'EDITOR'},{...RECORD,verificationStatus:'PENDING',isOwn:true}),true);
  assert.equal(canEditPopulation({id:'e',role:'EDITOR'},{...RECORD,verificationStatus:'REJECTED',isOwn:true}),false);
  assert.equal(canEditPopulation({id:'e',role:'EDITOR'},{...RECORD,isOwn:true}),false,'verified own record needs a change request');
  assert.equal(canEditPopulation({role:'REVIEWER'},{...RECORD,verificationStatus:'REJECTED'}),false);
  assert.equal(canEditPopulation({role:'ADMIN'},RECORD),true);
  assert.equal(canProposePopulation({role:'EDITOR'},RECORD),true);
  assert.equal(canProposePopulation({role:'EDITOR'},{...RECORD,verificationStatus:'PENDING'}),false);
  assert.equal(canProposePopulation({role:'REVIEWER'},RECORD),false);
  assert.equal(canModeratePopulation({role:'REVIEWER'},RECORD,'verify'),false);
  assert.equal(canModeratePopulation({role:'REVIEWER'},{...RECORD,needsReview:true},'verify'),true);
  assert.equal(canModeratePopulation({role:'REVIEWER'},{...RECORD,isPreferred:true},'preferred'),false);
  assert.equal(canModeratePopulation({role:'EDITOR'},{...RECORD,verificationStatus:'PENDING'},'verify'),false);
});
test('create posts to the village collection without version fields',async t=>{
  const f=fixture(t,{role:'EDITOR'});
  await f.pages.populationCreate('beita');await flush();
  f.fill('populationForm',values(null,{population:'0',referenceYear:'2017',sourceId:SID}));await f.submit('populationForm');
  assert.equal(f.writes().length,0,'zero population is rejected locally');
  f.fill('populationForm',values(null,{population:'950',referenceYear:'2017',sourceId:SID}));await f.submit('populationForm');
  assert.deepEqual(f.writes()[0].body,{population:950,referenceYear:2017,isEstimate:false,sourceId:SID});
  assert.equal(f.writes()[0].path,`/villages/${VID}/population-records`);assert.equal(location.hash,'#/population/'+PID);
});
test('reviewer PATCH uses expectedVersion, never version',async t=>{
  const f=fixture(t,{role:'REVIEWER'});
  await f.pages.populationDetail(PID);await flush();
  f.fill('populationForm',values(RECORD,{population:'1250'}));await f.submit('populationForm');
  assert.deepEqual(f.writes()[0],{path:'/population-records/'+PID,method:'PATCH',body:{population:1250,expectedVersion:4},signal:f.scope.signal,retryAuth:false});
  assert.equal(f.reloads(),1);
});
test('preferred selection sends the current preferred record, or explicit null',async t=>{
  const prev={...RECORD,id:OTHER,isPreferred:true,version:9,population:1000};
  const f=fixture(t,{preferred:prev});
  await f.pages.populationDetail(PID);await flush();
  assert.ok(f.calls.some(c=>c.path===`/villages/${VID}/population-records?referenceYear=2017&limit=1`));
  await click(f,'populationAction','preferred');
  assert.deepEqual(f.writes()[0].body,{expectedVersion:4,expectedPreferred:{id:OTHER,version:9}});
  const g=fixture(t);
  await g.pages.populationDetail(PID);await flush();await click(g,'populationAction','preferred');
  assert.deepEqual(g.writes()[0].body,{expectedVersion:4,expectedPreferred:null});
});
test('moderation conflict locks actions and requires a fresh read',async t=>{
  const f=fixture(t,{record:{...RECORD,verificationStatus:'PENDING'},request:(p,o)=>{if(o.method)throw new ApiError(409,'VERSION_CONFLICT');}});
  await f.pages.populationDetail(PID);await flush();
  await click(f,'populationAction','verify');
  assert.deepEqual(f.writes()[0].body,{expectedVersion:4});
  assert.match(f.nodes.get('recovery').innerHTML,/إعادة تحميل/);
  await click(f,'populationAction','reject');assert.equal(f.writes().length,1);
});
test('admin delete confirms and sends DELETE without a body',async t=>{
  const f=fixture(t,{role:'ADMIN'});
  await f.pages.populationDetail(PID);await flush();await click(f,'populationAction','delete');
  assert.equal(f.writes()[0].method,'DELETE');assert.equal(f.writes()[0].body,undefined);assert.equal(location.hash,'#/village/beita');
});
test('editor on a verified record submits a change request with baseVersion and only changes',async t=>{
  const f=fixture(t,{role:'EDITOR',id:'editor'});
  await f.pages.populationDetail(PID);await flush();
  assert.ok(!f.root.innerHTML.includes('id="populationForm"'));
  f.fill('proposalForm',{...values(RECORD,{population:'1300'}),reason:' census correction '});await f.submit('proposalForm');
  assert.deepEqual(f.writes()[0].body,{entityType:'PopulationRecord',entityId:PID,baseVersion:4,proposedChanges:{population:1300},reason:'census correction'});
  assert.equal(location.hash,'#/change-request/'+CRID);
});
test('rejected records show no edit or proposal form',async t=>{
  const f=fixture(t,{role:'EDITOR',record:{...RECORD,verificationStatus:'REJECTED'}});
  await f.pages.populationDetail(PID);await flush();
  assert.ok(!f.root.innerHTML.includes('<form'));assert.match(f.root.innerHTML,/المرفوض لا يُعدّل/);
});
test('reviewer cannot approve own request; another reviewer approves and rejects with required comment',async t=>{
  const own=fixture(t,{role:'REVIEWER',id:'editor'});
  await own.pages.changeRequestDetail(CRID);await flush();
  assert.ok(!own.buttons.some(b=>b.dataset.crAction));assert.match(own.root.innerHTML,/قدّمتِه بنفسك/);
  const f=fixture(t,{role:'REVIEWER'});
  await f.pages.changeRequestDetail(CRID);await flush();
  assert.match(f.root.innerHTML,/1,200|1٬200|١٬٢٠٠/);
  await click(f,'crAction','reject');
  assert.equal(f.writes().length,0);assert.match(f.nodes.get('actionMsg').innerHTML,/سبب الرفض/);
  f.nodes.get('field-reviewComment').value='duplicate';
  await click(f,'crAction','reject');
  assert.deepEqual(f.writes()[0],{path:`/change-requests/${CRID}/reject`,method:'POST',body:{reviewComment:'duplicate'},signal:f.scope.signal,retryAuth:false});
  const g=fixture(t,{role:'ADMIN'});
  await g.pages.changeRequestDetail(CRID);await flush();await click(g,'crAction','approve');
  assert.deepEqual(g.writes()[0].body,{});
});
test('editor withdraws own pending request; withdrawn requests are labelled, not a new status',async t=>{
  const f=fixture(t,{role:'EDITOR',id:'editor'});
  await f.pages.changeRequestDetail(CRID);await flush();
  await click(f,'crAction','withdraw');
  assert.deepEqual(f.writes()[0].body,{});assert.equal(f.writes()[0].path,`/change-requests/${CRID}/withdraw`);
  const g=fixture(t,{role:'EDITOR',id:'editor',cr:{...CR,status:'REJECTED',reviewedById:'editor',reviewComment:'Withdrawn by requester'}});
  await g.pages.changeRequestDetail(CRID);await flush();
  assert.match(g.root.innerHTML,/سحبه مقدّم الطلب/);assert.ok(!g.buttons.some(b=>b.dataset.crAction));
});
test('stale base version is surfaced before approval',async t=>{
  const f=fixture(t,{role:'REVIEWER',record:{...RECORD,version:6}});
  await f.pages.changeRequestDetail(CRID);await flush();
  assert.match(f.root.innerHTML,/تغيّر السجل منذ إرسال الطلب/);
});
test('queue: reviewers default to pending; editors never send requestedById',async t=>{
  const f=fixture(t,{role:'REVIEWER'});
  await f.pages.changeRequests(new URLSearchParams());await flush();
  assert.ok(f.calls.some(c=>c.path.startsWith('/change-requests?status=PENDING')));
  const g=fixture(t,{role:'EDITOR',id:'editor'});
  await g.pages.changeRequests(new URLSearchParams());await flush();
  const list=g.calls.find(c=>c.path.startsWith('/change-requests'));
  assert.ok(!list.path.includes('requestedById'));assert.ok(!list.path.includes('status='));
  const guest=fixture(t,{role:null});
  await guest.pages.changeRequests(new URLSearchParams());assert.equal(guest.calls.length,0);
});
test('editor sees the edit form for own pending population only; another user\'s pending record shows the reason',async t=>{
  const own=fixture(t,{role:'EDITOR',id:'editor',record:{...RECORD,verificationStatus:'PENDING',isOwn:true}});
  await own.pages.populationDetail(PID);await flush();
  assert.ok(own.root.innerHTML.includes('id="populationForm"'));
  const other=fixture(t,{role:'EDITOR',id:'editor',record:{...RECORD,verificationStatus:'PENDING',isOwn:false}});
  await other.pages.populationDetail(PID);await flush();
  assert.ok(!other.root.innerHTML.includes('id="populationForm"'));assert.match(other.root.innerHTML,/مستخدمٌ آخر/);
});

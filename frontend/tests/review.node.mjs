import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createReviewPages, reviewListPath, REVIEW_MODULES } from '../js/review-pages.js';
import { renderCoverage } from '../js/coverage-view.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const VID='00000000-0000-4000-8000-0000000000aa', RID='00000000-0000-4000-8000-0000000000bb';
const section=(total,over={})=>({total,verification:{pending:0,verified:total,rejected:0},sources:{active:total,unassigned:0,unavailable:0},years:{applicable:true,earliest:null,latest:null},...over});
const COVERAGE={villageId:VID,policyVersion:'1.0',generatedAt:'x',fields:{nameAr:'PRESENT',nameEn:'MISSING',coordinates:'PARTIAL',locationDescription:'MISSING',historicalOverview:'PRESENT',elevationM:'PRESENT',areaDunums:'MISSING'},
  sections:{population:{...section(2),preferred:1,alternatives:1,distinctYears:1,estimates:0,needsReview:0},historicalEvents:section(0),landmarks:{...section(3),years:{applicable:false,earliest:null,latest:null}},heritage:section(0),economy:section(1,{years:{applicable:true,earliest:0,latest:2020}}),facilities:section(0)},flags:[]};
const meta={page:1,totalPages:1,total:1,hasNextPage:false,hasPrevPage:false};

test('review route and list paths use only supported filters',()=>{
  assert.equal(parseRoute('#/review?status=PENDING').page,'review');
  assert.equal(reviewListPath('villages','PENDING'),'/villages?verificationStatus=PENDING');
  assert.equal(reviewListPath('sources','REJECTED'),'/sources?verificationStatus=REJECTED');
  assert.equal(reviewListPath('landmarks','PENDING',VID),`/villages/${VID}/landmarks?verificationStatus=PENDING`);
  assert.equal(reviewListPath('population','PENDING',VID),`/villages/${VID}/population-records?includeAll=true&verificationStatus=PENDING`);
  assert.equal(reviewListPath('population','VERIFIED',VID,true),`/villages/${VID}/population-records?includeAll=true&needsReview=true&verificationStatus=VERIFIED`);
  assert.ok(!reviewListPath('population','PENDING',VID).includes('isPreferred'));
});
test('moderation bodies match each module contract',()=>{
  assert.deepEqual(REVIEW_MODULES.villages.body({version:3}),{version:3});
  assert.deepEqual(REVIEW_MODULES.sources.body({version:3}),{expectedVersion:3});
  assert.deepEqual(REVIEW_MODULES.population.body({version:3}),{expectedVersion:3});
  for(const k of ['events','landmarks','heritage','economy','facilities'])assert.deepEqual(REVIEW_MODULES[k].body({version:3}),{version:3});
});
test('coverage shows presence and verification separately, without percentages',()=>{
  const html=renderCoverage(COVERAGE,{slug:'beita',canAdd:true,canEditVillage:true});
  assert.ok(!html.includes('%'));
  assert.match(html,/لا يعني صحتها أو توثيقها/);
  assert.match(html,/جزئي/);assert.match(html,/لا ينطبق/);assert.match(html,/0–2020/);
  assert.match(html,/#\/village\/beita\/content\/events\/new/);assert.match(html,/#\/village\/beita\/population\/new/);
  assert.match(html,/استكمال بيانات القرية/);
  const guest=renderCoverage(COVERAGE,{slug:'beita'});
  assert.ok(!guest.includes('/new'));assert.ok(!guest.includes('/edit'));
  assert.match(renderCoverage(null),/غير متاحة/);
});

function fixture(t,{role='REVIEWER',request}={}) {
  const dom=domFixture(),calls=[],scope=createScope();
  const session={user:()=>role?{id:'r',role}:null,current:()=>({id:'s'})};
  const pages=createReviewPages({root:dom.root,scope,session,request:async(path,options={})=>{
    calls.push({path,...options});
    if(request){const r=await request(path,options);if(r!==undefined)return r;}
    if(options.method)return {data:{}};
    if(path.endsWith('/coverage'))return {data:COVERAGE};
    if(path==='/villages/beita')return {data:{id:VID,slug:'beita',nameAr:'بيتا',version:2,verificationStatus:'VERIFIED'}};
    if(path.startsWith('/villages/')&&!path.includes('?'))throw new ApiError(404);
    if(path.startsWith('/villages?limit=10'))return {data:[{id:VID,slug:'beita',nameAr:'بيتا'},{id:RID,slug:'beit',nameAr:'بيت'}],meta:{total:2}};
    return {data:[{id:RID,title:'S',nameAr:'N',name:'N',slug:'n',verificationStatus:'PENDING',version:5,sourceId:null}],meta};
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,calls,scope};
}

test('review workspace is reviewer-only and loads global queues without fan-out',async t=>{
  const g=fixture(t,{role:'EDITOR'});await g.pages.review(new URLSearchParams());assert.equal(g.calls.length,0);
  const f=fixture(t);await f.pages.review(new URLSearchParams());
  assert.deepEqual(f.calls.map(c=>c.path).sort(),['/sources?verificationStatus=PENDING&page=1&limit=20','/villages?verificationStatus=PENDING&page=1&limit=20'].sort());
});
test('selected village loads one bounded request per section plus coverage',async t=>{
  const f=fixture(t);await f.pages.review(new URLSearchParams('village=beita&status=REJECTED'));await flush();
  const paths=f.calls.map(c=>c.path);
  for(const k of ['events','landmarks','heritage','economy','facilities'])assert.ok(paths.includes(`/villages/${VID}/${k}?verificationStatus=REJECTED&page=1&limit=20`),k);
  assert.ok(paths.includes(`/villages/${VID}/population-records?includeAll=true&verificationStatus=REJECTED&page=1&limit=20`));
  assert.ok(paths.includes(`/villages/${VID}/coverage`));
  assert.ok(paths.length<=10);
  const m=fixture(t);await m.pages.review(new URLSearchParams('village=beita&module=heritage'));await flush();
  assert.equal(m.calls.filter(c=>c.path.includes(`/villages/${VID}/`)&&!c.path.endsWith('/coverage')).length,1);
});
test('ambiguous village search asks for an explicit choice',async t=>{
  const f=fixture(t);await f.pages.review(new URLSearchParams('village=بيت'));await flush();
  assert.match(f.nodes.get('villageQueue').innerHTML,/عدة قرى مطابقة/);
});
test('row moderation posts once with the module body; a conflict locks the row until refresh',async t=>{
  let conflict=true;
  const f=fixture(t,{request:(p,o)=>{if(o.method&&conflict)throw new ApiError(409,'VERSION_CONFLICT');}});
  await f.pages.review(new URLSearchParams());
  const box=f.nodes.get('q-sources');
  const button={dataset:{reviewId:RID,reviewKey:'sources',reviewAct:'verify',reviewVersion:'5'},disabled:false};
  const target={closest:()=>button};
  await box.events.click({target});await flush();await flush();
  const post=f.calls.find(c=>c.method==='POST');
  assert.equal(post.path,`/sources/${RID}/verify`);assert.deepEqual(post.body,{expectedVersion:5});assert.equal(post.retryAuth,false);
  assert.match(f.nodes.get('reviewMsg').innerHTML,/تعارض/);
  conflict=false;await box.events.click({target});await flush();
  assert.equal(f.calls.filter(c=>c.method==='POST').length,1,'locked row is not re-posted');
});
test('cross-village scan is explicit, batched and bounded; results are marked partial',async t=>{
  const f=fixture(t);await f.pages.review(new URLSearchParams('module=heritage'));await flush();
  const before=f.calls.length;
  assert.match(f.nodes.get('villageQueue').innerHTML,/لم يبدأ/);
  assert.equal(before,2,'no scan requests until asked');
  await f.nodes.get('scanNext').events.click({});await flush();await flush();await flush();
  const paths=f.calls.slice(before).map(c=>c.path);
  assert.equal(paths[0],'/villages?page=1&limit=5&sort=nameAr&order=asc');
  assert.deepEqual(paths.slice(1),[`/villages/${RID}/heritage?verificationStatus=PENDING&limit=1`]);
  assert.match(f.nodes.get('scanProgress').textContent,/اكتمل المسح/);
  assert.match(f.nodes.get('scanResults').innerHTML,/module=heritage&village=n/);
});
test('runBounded never exceeds its concurrency and stops when asked',async()=>{
  const { runBounded }=await import('../js/review-pages.js');
  let live=0,peak=0,done=0;
  await runBounded([...Array(10).keys()],3,async()=>{live++;peak=Math.max(peak,live);await flush();live--;done++;});
  assert.equal(peak,3);assert.equal(done,10);
  let seen=0;const ok=await runBounded([...Array(10).keys()],2,async i=>{seen++;if(i===1)return false;});
  assert.equal(ok,false);assert.ok(seen<10);
});
test('village queue lists alternate names by status with versioned verify/reject',async t=>{
  const NAME={id:RID,name:'Bayta',nameType:'TRANSLITERATION',verificationStatus:'PENDING',version:4};
  const f=fixture(t,{request:p=>{if(p==='/villages/beita'||p===`/villages/${VID}`)return {data:{id:VID,slug:'beita',nameAr:'بيتا',names:[NAME,{...NAME,id:'x',verificationStatus:'VERIFIED'}]}};}});
  await f.pages.review(new URLSearchParams('village=beita&module=names'));await flush();
  const html=f.nodes.get('q-names').innerHTML;
  assert.match(html,/Bayta/);assert.ok(!html.includes('/name/x'),'other statuses filtered out');
  assert.equal(f.calls.filter(c=>c.path.includes('/names')).length,0,'names come from the detail, no list endpoint');
  const button={dataset:{reviewId:RID,reviewKey:'names',reviewAct:'verify',reviewVersion:'4'},disabled:false};
  await f.nodes.get('q-names').events.click({target:{closest:()=>button}});await flush();await flush();
  const post=f.calls.find(c=>c.method==='POST');
  assert.equal(post.path,`/villages/${VID}/names/${RID}/verify`);assert.deepEqual(post.body,{version:4});assert.equal(post.retryAuth,false);
});

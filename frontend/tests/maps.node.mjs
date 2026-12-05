import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { project, fitView, mapMarkup, hasCoordinates, mountMap, ATTRIBUTION } from '../js/map-view.js';
import { createGeoPages, geoBody, geoErrorMessage } from '../js/geo-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture, Element } from './dom-fixture.mjs';

const VID='00000000-0000-4000-8000-0000000000aa', REF='00000000-0000-4000-8000-0000000000bb';
test('projection and fitting are deterministic and keep zero coordinates',()=>{
  const p=project(0,0,1);assert.equal(p.x,256);assert.equal(Math.round(p.y),256);
  assert.equal(hasCoordinates({latitude:0,longitude:0}),true);
  assert.equal(hasCoordinates({latitude:null,longitude:35}),false);
  assert.equal(hasCoordinates({latitude:'x',longitude:35}),false);
  assert.deepEqual(fitView([{latitude:0,longitude:0}],640,340),{zoom:13,lat:0,lng:0});
  const v=fitView([{latitude:32.1,longitude:35.2},{latitude:32.3,longitude:35.4}],640,340);
  assert.ok(v.zoom>=8&&v.zoom<=12);assert.equal(fitView([],640,340),null);
});
test('markup uses OSM tiles, escapes labels and renders accessible markers',()=>{
  const html=mapMarkup([{latitude:32.2,longitude:35.3,label:'<b>x</b>',kind:'landmark'}],{zoom:12,lat:32.2,lng:35.3},640,340);
  assert.match(html,/https:\/\/tile\.openstreetmap\.org\/12\//);assert.ok(!html.includes('<b>x</b>'));assert.match(html,/aria-label="&lt;b&gt;x&lt;\/b&gt;"/);
  assert.match(ATTRIBUTION,/OpenStreetMap contributors/);
});
test('mountMap reports missing coordinates and shows attribution only with points',()=>{
  const scope=createScope(),box=new Element();
  const empty=mountMap({container:box,scope,points:[{latitude:null,longitude:null,label:'a'}]});
  assert.equal(empty.missing,1);assert.match(box.innerHTML,/لا توجد إحداثيات/);
  const some=mountMap({container:box,scope,points:[{latitude:0,longitude:0,label:'zero'},{label:'none'}]});
  assert.equal(some.located.length,1);assert.equal(some.missing,1);assert.match(box.innerHTML,/OpenStreetMap contributors/);assert.match(box.innerHTML,/1 عنصر دون إحداثيات|١ عنصر دون إحداثيات/);
  scope.dispose();
});
test('geo route and request body follow the backend contract',()=>{
  assert.deepEqual(parseRoute('#/village/beita/geo'),{page:'villageGeo',slug:'beita'});
  assert.deepEqual(geoBody({candidateRef:REF},{version:4},{confirmed:true,overwrite:false}),{candidateRef:REF,version:4,confirm:true,overwriteExisting:false});
  assert.match(geoErrorMessage(new ApiError(503)),/غير مفعّلة/);assert.match(geoErrorMessage(new ApiError(400)),/انتهت صلاحيته/);
  assert.match(geoErrorMessage(new ApiError(429,undefined,[],undefined,'30')),/30/);
});
function fixture(t,{role='REVIEWER',village={id:VID,slug:'beita',nameAr:'بيتا',latitude:null,longitude:null,version:4},lookup,request}={}) {
  const dom=domFixture(),calls=[],scope=createScope();
  const session={user:()=>role?{id:'r',role}:null,current:()=>({id:'s'})};
  const pages=createGeoPages({root:dom.root,scope,session,reload(){},confirm:()=>true,request:async(path,o={})=>{
    calls.push({path,...o});
    if(request){const r=await request(path,o);if(r!==undefined)return r;}
    if(path.endsWith('/geo-candidates'))return {data:lookup};
    if(o.method)return {data:{}};
    return {data:village};
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,calls};
}
const future=new Date(Date.now()+600000).toISOString();
const candidate={candidateRef:REF,expiresAt:future,latitude:32.1,longitude:35.2,displayName:'Place',provider:'nominatim',providerReference:'node/1',address:{},match:{name:'exact',governorate:'unconfirmed'}};
const attribution={text:'© OpenStreetMap contributors',url:'https://www.openstreetmap.org/copyright',licence:'ODbL 1.0'};
test('geo page is reviewer-only and lookup happens only on explicit action',async t=>{
  const g=fixture(t,{role:'EDITOR'});await g.pages.villageGeo('beita');assert.equal(g.calls.length,0);
  const f=fixture(t,{lookup:{villageId:VID,version:4,status:'no_match',candidates:[],attribution}});
  await f.pages.villageGeo('beita');assert.ok(!f.calls.some(c=>c.path.includes('geo-candidates')));
  await f.nodes.get('geoLookup').fire('click');await flush();
  assert.match(f.nodes.get('geoResult').innerHTML,/لم تُخترع/);assert.match(f.nodes.get('geoResult').innerHTML,/ODbL/);
});
test('applying requires a selection and manual confirmation, then posts candidateRef and version',async t=>{
  const f=fixture(t,{lookup:{villageId:VID,version:4,status:'candidates_found',candidates:[candidate],attribution}});
  await f.pages.villageGeo('beita');await f.nodes.get('geoLookup').fire('click');await flush();
  const form=f.nodes.get('geoForm'),field=n=>form.elements.find(e=>e.name===n);
  await form.fire('submit');await flush();
  assert.match(f.nodes.get('geoMsg').innerHTML,/اختاري مرشحاً/);
  field('candidate').checked=true;await form.fire('submit');await flush();
  assert.match(f.nodes.get('geoMsg').innerHTML,/التأكيد اليدوي/);
  field('confirmed').checked=true;await form.fire('submit');await flush();await flush();
  const post=f.calls.filter(c=>c.method==='POST');
  assert.equal(post.length,1);assert.equal(post[0].path,`/villages/${VID}/geo-enrichment`);
  assert.deepEqual(post[0].body,{candidateRef:REF,version:4,confirm:true,overwriteExisting:false});assert.equal(location.hash,'#/village/beita');
});
test('existing coordinates (including zero) require explicit overwrite',async t=>{
  const f=fixture(t,{village:{id:VID,slug:'beita',nameAr:'بيتا',latitude:0,longitude:0,version:4},lookup:{villageId:VID,version:4,status:'candidates_found',candidates:[candidate],attribution}});
  await f.pages.villageGeo('beita');await f.nodes.get('geoLookup').fire('click');await flush();
  const form=f.nodes.get('geoForm'),field=n=>form.elements.find(e=>e.name===n);
  field('candidate').checked=true;field('confirmed').checked=true;await form.fire('submit');await flush();
  assert.match(f.nodes.get('geoMsg').innerHTML,/أكدي الاستبدال/);assert.ok(!f.calls.some(c=>c.method));
  field('overwrite').checked=true;await form.fire('submit');await flush();await flush();
  assert.equal(f.calls.find(c=>c.method).body.overwriteExisting,true);
});
test('expired candidates and stale versions are refused locally',async t=>{
  const f=fixture(t,{lookup:{villageId:VID,version:4,status:'candidates_found',candidates:[{...candidate,expiresAt:'2000-01-01T00:00:00Z'}],attribution}});
  await f.pages.villageGeo('beita');await f.nodes.get('geoLookup').fire('click');await flush();
  const form=f.nodes.get('geoForm');form.elements.forEach(e=>{e.checked=true;});await form.fire('submit');await flush();
  assert.match(f.nodes.get('geoMsg').innerHTML,/انتهت صلاحية/);assert.ok(!f.calls.some(c=>c.method));
  const g=fixture(t,{lookup:{villageId:VID,version:5,status:'candidates_found',candidates:[candidate],attribution}});
  await g.pages.villageGeo('beita');await g.nodes.get('geoLookup').fire('click');await flush();
  assert.match(g.nodes.get('geoResult').innerHTML,/تغيّرت نسخة القرية/);
});
test('provider unavailable is reported without breaking the page',async t=>{
  const f=fixture(t,{request:(p)=>{if(p.endsWith('/geo-candidates'))throw new ApiError(503);}});
  await f.pages.villageGeo('beita');await f.nodes.get('geoLookup').fire('click');await flush();
  assert.match(f.nodes.get('geoResult').innerHTML,/غير مفعّلة أو غير متاحة/);
});
test('pan, unproject and clamp keep the view inside valid coordinates',async()=>{
  const { panView, unproject, clampView, project:proj }=await import('../js/map-view.js');
  const c=proj(32.2,35.3,12),back=unproject(c.x,c.y,12);
  assert.ok(Math.abs(back.lat-32.2)<1e-9&&Math.abs(back.lng-35.3)<1e-9);
  const moved=panView({zoom:12,lat:32.2,lng:35.3},256,0);assert.ok(moved.lng<35.3,'dragging right moves the centre west');assert.ok(Math.abs(moved.lat-32.2)<1e-9);
  assert.deepEqual(clampView({zoom:40,lat:95,lng:190}),{zoom:17,lat:85.05,lng:-170});
  assert.deepEqual(clampView({zoom:'x',lat:NaN,lng:undefined}),{zoom:3,lat:0,lng:0});
  assert.ok(panView({zoom:3,lat:85,lng:0},0,100000).lat<=85.05);
});
test('dragging redraws once at the end, and a drag is not taken as a point click',async t=>{
  const dom=domFixture(),scope=createScope();t.after(()=>{scope.dispose();dom.restore();});
  const map=mountMap({container:dom.root,scope,points:[{latitude:32.2,longitude:35.3,label:'a'},{latitude:32.25,longitude:35.35,label:'b'}]});
  const canvas=dom.nodes.get('mapCanvas');canvas.style={};const before=map.view;
  canvas.events.pointerdown({pointerId:1,clientX:100,clientY:100,button:0});
  canvas.events.pointermove({pointerId:1,clientX:160,clientY:120});
  assert.equal(canvas.style.transform,'translate(60px, 20px)');assert.deepEqual(map.view,before,'no redraw while dragging');
  canvas.events.pointerup({pointerId:1});
  assert.equal(canvas.style.transform,'');assert.ok(map.view.lng<before.lng&&map.view.lat>before.lat);
  const marker={dataset:{mapPoint:'0'},classList:{contains:()=>true},closest:()=>marker};
  dom.root.events.click({target:{closest:s=>s==='.map__canvas'?canvas:marker}});
  assert.equal(dom.nodes.get('mapPopup').hidden,undefined,'click right after a drag is ignored');
  dom.root.events.click({target:{closest:()=>marker}});assert.equal(dom.nodes.get('mapPopup').hidden,false);
  map.setPoints([{latitude:1,longitude:1,label:'c'},{label:'none'}],'note');
  assert.equal(map.missing,1);assert.match(dom.nodes.get('mapList').innerHTML,/>c</);
  scope.dispose();canvas.events.pointerdown({pointerId:2,clientX:0,clientY:0,button:0});
});

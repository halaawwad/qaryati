import test from 'node:test';
import assert from 'node:assert/strict';
import { pagedPanel } from '../js/public-data.js';
import { renderGrowth, renderPopulation } from '../js/population-view.js';
import { installImageFallback } from '../js/image-fallback.js';
import { createScope } from '../js/lifecycle.js';
import { MODULES } from '../js/presentation.js';

test('page replacement deduplicates IDs and discards stale page responses', async () => {
  const scope=createScope(), box={innerHTML:'',setAttribute(){}};
  let resolve;
  const panel=pagedPanel({box,scope,path:'/villages/v/events?category=OTHER',request:async path=>{
    assert.match(path,/category=OTHER/);
    if(path.includes('page=1&'))return new Promise(r=>{resolve=r;});
    return {data:[{id:'new'},{id:'new'}],meta:{page:2,totalPages:8,total:160}};
  },render:rows=>JSON.stringify(rows)});
  const old=panel.load();await panel.load(2);
  resolve({data:[{id:'old'}],meta:{page:1,totalPages:8,total:160}});await old;
  assert.equal((box.innerHTML.match(/"new"/g)||[]).length,1);assert.doesNotMatch(box.innerHTML,/"old"/);scope.dispose();
});

test('pagination rejects unavailable metadata instead of silently truncating',async()=>{
  const scope=createScope(),box={innerHTML:'',setAttribute(){}};
  await pagedPanel({box,scope,path:'/items',request:async()=>({data:[]}),render:()=>''}).load();
  assert.match(box.innerHTML,/data-retry/);assert.match(box.innerHTML,/بيانات الصفحات غير متاحة/);scope.dispose();
});

test('growth renders irregular year spacing, zero values, estimates and actual source IDs',()=>{
  const html=renderGrowth({records:[
    {referenceYear:2000,population:0,isEstimate:false,sourceId:'census-other'},
    {referenceYear:2001,population:10,isEstimate:true,sourceId:'<unsafe>'},
    {referenceYear:2010,population:20,isEstimate:false,sourceId:null}
  ],summary:{fromYear:2000,toYear:2010,change:20,percentChange:null}});
  assert.match(html,/cx="604"/);assert.match(html,/cx="547.2"/);assert.match(html,/cx="36"/);
  assert.match(html,/census-other/);assert.match(html,/&lt;unsafe&gt;/);assert.doesNotMatch(html,/PCBS|الجهاز المركزي|NaN|Infinity/);
  assert.match(html,/تقدير/);assert.match(html,/غير متاح/);assert.match(html,/<caption>/);assert.match(html,/role="img"/);
});

test('growth empty and insufficient data remain distinct; preferred does not imply verified',()=>{
  assert.match(renderGrowth({records:[],summary:null}),/لا توجد قيم/);
  assert.match(renderGrowth({records:[{referenceYear:0,population:0}],summary:null}),/لا توجد سنوات كافية/);
  const html=renderPopulation([{referenceYear:0,population:0,isPreferred:true,verificationStatus:'REJECTED',sourceId:'source'}]);
  assert.match(html,/badge--REJECTED/);assert.match(html,/لا يعني موثّقاً/);assert.match(html,/<td>0<\/td>/);
  for(const key of ['economy','facilities','events'])assert.match(MODULES.find(m=>m.key===key).extra({asOfYear:0,eventYear:0}),/0/);
});

test('failed illustrative image becomes an accessible local placeholder without another request',()=>{
  const scope=createScope();let handler,output;
  const root={addEventListener(type,fn,options){assert.equal(type,'error');assert.equal(options.capture,true);handler=fn;}};
  installImageFallback(root,scope);
  const attrs={};const placeholder={setAttribute(k,v){attrs[k]=v;}};
  handler({target:{tagName:'IMG',hasAttribute:()=>true,className:'card__img',ownerDocument:{createElement:()=>placeholder},replaceWith(node){output=node;}}});
  assert.equal(output,placeholder);assert.equal(attrs.role,'img');assert.match(attrs['aria-label'],/غير متاحة/);assert.match(output.className,/card__img/);assert.equal(output.src,undefined);scope.dispose();
});


test('empty pagination normalizes route page without a page-one-of-zero pager', async()=>{
  const scope=createScope(),box={innerHTML:'',setAttribute(){}},pages=[];let calls=0;
  await pagedPanel({box,scope,path:'/items?filter=kept',page:99,onPage:p=>pages.push(p),render:()=>'',request:async()=>{calls++;return {data:[],meta:{page:99,totalPages:0,total:0}};}}).load();
  assert.equal(calls,1);assert.deepEqual(pages,[1]);assert.match(box.innerHTML,/لا توجد سجلات/);assert.doesNotMatch(box.innerHTML,/<nav|صفحة/);scope.dispose();
});

test('out-of-range page makes one corrective GET preserving filters and normalizes route state',async()=>{
  const scope=createScope(),box={innerHTML:'',setAttribute(){}},paths=[],pages=[];
  await pagedPanel({box,scope,path:'/items?filter=kept',page:99,onPage:p=>pages.push(p),render:rows=>rows[0].id,request:async path=>{
    paths.push(path);const page=Number(new URL(path,'http://test').searchParams.get('page'));
    return {data:page===3?[{id:'last-page'}]:[],meta:{page,totalPages:3,total:41}};
  }}).load();
  assert.equal(paths.length,2);assert.ok(paths.every(p=>p.includes('filter=kept')));assert.match(paths[1],/page=3/);assert.deepEqual(pages,[3]);assert.match(box.innerHTML,/last-page/);scope.dispose();
});

test('shrinking pagination stops after two requests and exposes explicit retry',async()=>{
  const scope=createScope(),box={innerHTML:'',setAttribute(){}};let calls=0;
  await pagedPanel({box,scope,path:'/items',page:99,render:()=>'',request:async path=>{
    calls++;return {data:[],meta:{page:Number(new URL(path,'http://test').searchParams.get('page')),totalPages:calls===1?3:2,total:21}};
  }}).load();
  assert.equal(calls,2);assert.match(box.innerHTML,/data-retry/);assert.doesNotMatch(box.innerHTML,/<nav/);scope.dispose();
});

test('stale correction response cannot replace a newer page or its route state',async()=>{
  const scope=createScope(),box={innerHTML:'',setAttribute(){}},pages=[];let resolve,started;
  const correcting=new Promise(r=>{started=r;});
  const panel=pagedPanel({box,scope,path:'/items',render:rows=>rows[0].id,onPage:p=>pages.push(p),request:async path=>{
    const page=Number(new URL(path,'http://test').searchParams.get('page'));
    if(page===99)return {data:[],meta:{page,totalPages:3}};
    if(page===3){started();return new Promise(r=>{resolve=r;});}
    return {data:[{id:'new'}],meta:{page,totalPages:3}};
  }});
  const old=panel.load(99);await correcting;await panel.load(1);resolve({data:[{id:'old'}],meta:{page:3,totalPages:3}});await old;
  assert.match(box.innerHTML,/new/);assert.doesNotMatch(box.innerHTML,/old/);assert.deepEqual(pages,[1]);scope.dispose();
});

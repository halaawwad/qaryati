import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransport, createApi } from '../js/api.js';
import { createSession, SESSION_KEY } from '../js/session.js';
import { ApiError } from '../js/errors.js';
import { apiBaseFor, validateApiBase, apiUrl } from '../js/config.js';
import { esc, safeUrl, errorBox } from '../js/render.js';
import { createScope, latestOnly, parseRoute } from '../js/lifecycle.js';
import { submitOnce, validateForm } from '../js/forms.js';
import { canReview } from '../js/permissions.js';
import { createPages } from '../js/pages.js';
import { createAuthPages } from '../js/auth-pages.js';

// All credentials below are synthetic. No real fetch, storage, databases or providers.
const location = new URL('http://localhost:5173');
const base = 'http://localhost:3000/api/v1';
const user = { id:'synthetic-user', fullName:'Test', role:'REVIEWER' };
const initial = { id:'session-1', accessToken:'synthetic-access-1', refreshToken:'synthetic-refresh-1', phase:'ready' };
const tokens = { accessToken:'synthetic-access-2', refreshToken:'synthetic-refresh-2' };
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; }
function storage() { const map=new Map([[SESSION_KEY,JSON.stringify(initial)]]); return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}; }
function locks() {
  const tails=new Map();
  return { request(name, options, fn=options) { const next=(tails.get(name)??Promise.resolve()).then(fn);tails.set(name,next.catch(()=>{}));return next; } };
}
function setup(transport, options={}) {
  const shared=options.storage??storage();
  const session=createSession({ storage:shared, locks:locks(), transport, uuid:()=> 'new-session', ...options });
  return { session, api:createApi(transport,session), storage:shared };
}
const transportFor = fetchImpl => createTransport(base,{location,fetchImpl});
const response = (status, body) => new Response(status===204?null:JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

test('concurrent expired requests refresh exactly once and retry with replacement access', async()=>{
  const gate=deferred(), entered=deferred(); let refreshes=0; const used=[];
  const {api}=setup(async(path,opts)=>{
    if(path==='/auth/refresh'){ refreshes++; entered.resolve(); await gate.promise; return tokens; }
    used.push(opts.token); if(opts.token===initial.accessToken) throw new ApiError(401,'UNAUTHORIZED'); return {data:path};
  });
  const a=api('/protected',{auth:true}), b=api('/other',{auth:true});
  await entered.promise; gate.resolve(); await Promise.all([a,b]);
  assert.equal(refreshes,1); assert.equal(used.filter(x=>x===tokens.accessToken).length,2);
});
test('two tabs share Web Lock and adopt rotated credentials without reuse',async()=>{
  const shared=storage(), lock=locks(), gate=deferred(), entered=deferred(); let calls=0;
  const transport=async()=>{ calls++;entered.resolve();await gate.promise;return tokens; };
  const a=setup(transport,{storage:shared,locks:lock}).session;
  const b=setup(transport,{storage:shared,locks:lock}).session;
  const first=a.refresh(initial),second=b.refresh(initial); await entered.promise;gate.resolve();await Promise.all([first,second]);
  assert.equal(calls,1);assert.equal(b.current().accessToken,tokens.accessToken);
});
test('already rotated credentials are adopted without a refresh call',async()=>{
  const {session,storage:shared}=setup(()=>assert.fail('must not refresh'));
  shared.setItem(SESSION_KEY,JSON.stringify({...initial,...tokens}));await session.refresh(initial);
});
test('unsupported lock API fails closed without sending refresh credentials',async()=>{
  const {session}=setup(()=>assert.fail('must not refresh'),{locks:null});
  await assert.rejects(session.refresh(initial),{code:'REAUTH_REQUIRED'});
});
test('no-Web-Locks fallback isolates tab sessions and does not touch shared credentials',async()=>{
  const shared=storage();const original=shared.getItem(SESSION_KEY);
  const a=setup(async path=>path==='/auth/login'?{...tokens,user}:null,{storage:shared,locks:null,uuid:()=> 'tab-a'}).session;
  const b=setup(async path=>path==='/auth/login'?{...tokens,user}:null,{storage:shared,locks:null,uuid:()=> 'tab-b'}).session;
  assert.equal(a.current(),null);assert.equal(b.current(),null);
  await a.login({});await b.login({});await a.logout();
  assert.equal(a.current(),null);assert.equal(b.current().id,'tab-b');assert.equal(shared.getItem(SESSION_KEY),original);
  assert.equal(setup(()=>assert.fail(),{storage:shared,locks:null}).session.current(),null);
});
test('all shared credential writes execute under the separate state lock',async()=>{
  const shared=storage(),scheduler=locks();let stateHeld=false;
  const lock={request(name,options,fn=options){return scheduler.request(name,options,async()=>{
    const state=name==='qaryati.session.state.v2';if(state)stateHeld=true;
    try{return await fn();}finally{if(state)stateHeld=false;}
  });}};
  const set=shared.setItem,remove=shared.removeItem;
  shared.setItem=(...args)=>{assert.ok(stateHeld);return set(...args);};
  shared.removeItem=(...args)=>{assert.ok(stateHeld);return remove(...args);};
  const {session,api}=setup(async path=>path==='/auth/login'?{...tokens,user}:path==='/auth/me'?{user}:path==='/auth/refresh'?tokens:null,{storage:shared,locks:lock});
  await session.refresh(initial);await session.login({});await session.restore(api);await session.logout();
});
test('state-lock wait is bounded without changing stored credentials',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const shared=storage();
  const lock={request(_name,{signal}){return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));}};
  const {session}=setup(()=>assert.fail('must not transmit'),{storage:shared,locks:lock});
  const pending=assert.rejects(session.login({}),{code:'TIMEOUT'});t.mock.timers.tick(30000);await pending;
  assert.equal(session.current().id,initial.id);
});
test('logout during refresh cannot restore session and revokes late replacement',async()=>{
  const gate=deferred(), entered=deferred(), revoked=[];
  const {session}=setup(async(path,o)=>{if(path==='/auth/refresh'){entered.resolve();return gate.promise;}revoked.push(o.body.refreshToken);});
  const pending=session.refresh(initial);await entered.promise;await session.logout();gate.resolve(tokens);
  await assert.rejects(pending,{code:'SESSION_CHANGED'});assert.equal(session.current(),null);
  assert.deepEqual(revoked,[initial.refreshToken,tokens.refreshToken]);
});
test('new login during refresh cannot be replaced by stale rotation',async()=>{
  const gate=deferred(),entered=deferred();
  const {session}=setup(async path=>{if(path==='/auth/refresh'){entered.resolve();return gate.promise;}if(path==='/auth/login')return {...tokens,user};});
  const pending=session.refresh(initial);await entered.promise;await session.login({});gate.resolve({accessToken:'late',refreshToken:'late'});
  await assert.rejects(pending,{code:'SESSION_CHANGED'});assert.equal(session.current().id,'new-session');assert.equal(session.user(),user);
});
test('older login cannot replace newer login',async()=>{
  const gate=deferred();let count=0,id=0;
  const {session}=setup(async path=>path==='/auth/login'?(++count===1?gate.promise:{...tokens,user}):null,{uuid:()=>String(++id)});
  const old=session.login({});await session.login({});gate.resolve({...tokens,user});
  await assert.rejects(old,{code:'SESSION_CHANGED'});assert.equal(session.current().id,'2');
});
test('cancelled login cannot publish even when transport ignores cancellation',async()=>{
  const gate=deferred(),controller=new AbortController();const {session}=setup(async path=>path==='/auth/login'?gate.promise:null);
  const pending=session.login({}, {signal:controller.signal});controller.abort();gate.resolve({...tokens,user});
  await assert.rejects(pending,{name:'AbortError'});assert.equal(session.current(),null);
});
test('received refresh 429 preserves session and permits later explicit recovery',async()=>{
  let count=0;const {session}=setup(async()=>{if(++count===1)throw new ApiError(429,'TOO_MANY_REQUESTS');return tokens;});
  await assert.rejects(session.refresh(initial),{status:429});assert.equal(session.current().phase,'ready');
  await session.refresh(initial);assert.equal(count,2);
});
for (const [name,error] of [['network loss',new ApiError()],['server failure',new ApiError(503)],['timeout',new ApiError(0,'TIMEOUT')]]) {
  test(`ambiguous refresh ${name} retains uncertain session and never reuses credential`,async()=>{
    let calls=0;const {session,storage:shared}=setup(async()=>{calls++;throw error;});
    await assert.rejects(session.refresh(initial),{code:'REFRESH_UNCERTAIN'});
    assert.equal(session.current().phase,'uncertain');
    const reloaded=setup(()=>assert.fail('must not retry consumed credential'),{storage:shared}).session;
    await assert.rejects(reloaded.refresh(initial),{code:'REFRESH_UNCERTAIN'});assert.equal(calls,1);
  });
}
test('crashed refreshing tab leaves durable marker preventing reuse',async()=>{
  const {session,storage:shared}=setup(()=>assert.fail('must not refresh'));
  shared.setItem(SESSION_KEY,JSON.stringify({...initial,phase:'refreshing'}));
  await assert.rejects(session.refresh(initial),{code:'REFRESH_UNCERTAIN'});
});
for(const status of [401,403])test(`invalid/inactive refresh ${status} clears session`,async()=>{
  const {session}=setup(async()=>{throw new ApiError(status);});await assert.rejects(session.refresh(initial),{status});assert.equal(session.current(),null);
});
test('restoration ignores stored role and revalidates /auth/me',async()=>{
  const {session,api}=setup(async(path,o)=>{assert.equal(path,'/auth/me');assert.equal(o.token,initial.accessToken);return {user};});
  assert.equal(session.user(),null);assert.equal(canReview(session.user()),false);
  await session.restore(api);assert.equal(session.user(),user);assert.equal(canReview(session.user()),true);
});
test('restoration refreshes expired access once before /auth/me retry',async()=>{
  const calls=[];const {session,api}=setup(async(path,o)=>{calls.push(path);if(path==='/auth/refresh')return tokens;if(o.token===initial.accessToken)throw new ApiError(401);return {user};});
  await session.restore(api);assert.deepEqual(calls,['/auth/me','/auth/refresh','/auth/me']);
});
test('temporary identity failure does not erase session or grant cached permissions',async()=>{
  const {session,api}=setup(async()=>{throw new ApiError(503);});await assert.rejects(session.restore(api));assert.ok(session.current());assert.equal(session.user(),null);
});
test('cross-tab storage logout removes validated identity',async()=>{
  let listener;const events={addEventListener:(_,fn)=>listener=fn,removeEventListener:()=>{}};
  const {session,api,storage:shared}=setup(async()=>({user}),{events});await session.restore(api);
  shared.removeItem(SESSION_KEY);listener({key:SESSION_KEY});assert.equal(session.user(),null);
});
test('unavailable storage prevents refresh before transmission',async()=>{
  const shared=storage();shared.setItem=()=>{throw Error('blocked');};
  const {session}=setup(()=>assert.fail('must not transmit'),{storage:shared});await assert.rejects(session.refresh(initial),{code:'STORAGE_UNAVAILABLE'});
});
test('204 is handled without JSON parsing',async()=>assert.equal(await transportFor(async()=>response(204))('/anything'),null));
test('structured errors preserve codes, field details and request ID, not raw server message',async()=>{
  const details=[{field:'body.name',message:'Required'}];
  await assert.rejects(transportFor(async()=>response(400,{error:{code:'VALIDATION_ERROR',message:'raw diagnostic',details,requestId:'request-1'}}))('/anything'),e=>{
    assert.equal(e.code,'VALIDATION_ERROR');assert.deepEqual(e.details,details);assert.equal(e.requestId,'request-1');assert.ok(!e.message.includes('raw diagnostic'));return true;
  });
});
for(const status of [400,403,404,409,413,429,500])test(`HTTP ${status} propagates without refresh or retries`,async()=>{
  let calls=0;const {api}=setup(async()=>{calls++;throw new ApiError(status);});await assert.rejects(api('/protected',{auth:true}),{status});assert.equal(calls,1);
});
test('second 401 ends retry cycle',async()=>{
  let calls=0;const {api}=setup(async path=>{calls++;if(path==='/auth/refresh')return tokens;throw new ApiError(401);});
  await assert.rejects(api('/protected',{auth:true}),{status:401});assert.equal(calls,3);
});
test('ambiguous mutation failure is never automatically retried',async()=>{
  let calls=0;const {api}=setup(async()=>{calls++;throw new ApiError();});await assert.rejects(api('/events/id',{method:'PATCH',body:{version:1}}));assert.equal(calls,1);
});
test('public requests never attach session credentials',async()=>{
  const {api}=setup(async(_p,o)=>assert.equal(o.token,undefined));await api('/villages');await api('/auth/login',{method:'POST',body:{}});
});
test('transport serializes JSON, forbids redirects and omits cookies',async()=>{
  await transportFor(async(url,o)=>{assert.equal(url,base+'/events/id');assert.equal(o.method,'PATCH');assert.equal(o.body,'{"version":1}');assert.equal(o.headers.Authorization,'Bearer synthetic');assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');return response(200,{data:{}});})('/events/id',{method:'PATCH',body:{version:1},token:'synthetic'});
});
test('redirect responses are rejected',async()=>{
  await assert.rejects(transportFor(async()=>({redirected:true}))('/x'),{code:'UNEXPECTED_REDIRECT'});
});
test('abort is not presented as network failure',async()=>{
  const controller=new AbortController();controller.abort();await assert.rejects(transportFor(()=>assert.fail())('/x',{signal:controller.signal}),{name:'AbortError'});
});
test('transport timeout aborts the request without a retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});let calls=0;
  const transport=createTransport(base,{location,timeoutMs:100,fetchImpl:async(_url,o)=>{
    calls++;return new Promise((_resolve,reject)=>o.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  }});
  const result=assert.rejects(transport('/x'),{code:'TIMEOUT'});t.mock.timers.tick(100);await result;assert.equal(calls,1);
});
test('waiting for another tab lock is bounded and sends no refresh',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const lock={request(_name,{signal}){return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));}};
  const {session}=setup(()=>assert.fail('must not transmit'),{locks:lock});
  const result=assert.rejects(session.refresh(initial),{code:'TIMEOUT'});t.mock.timers.tick(30000);await result;
  assert.equal(session.current().phase,'ready');
});
test('malformed successful refresh response marks credential uncertain',async()=>{
  const {session}=setup(async()=>({}));await assert.rejects(session.refresh(initial),{code:'REFRESH_UNCERTAIN'});assert.equal(session.current().phase,'uncertain');
});
test('429 retains Retry-After metadata',async()=>{
  const transport=transportFor(async()=>new Response(JSON.stringify({error:{code:'TOO_MANY_REQUESTS'}}),{status:429,headers:{'Retry-After':'30'}}));
  await assert.rejects(transport('/x'),e=>e.status===429&&e.retryAfter==='30');
});
test('trusted configuration keeps localhost and rejects arbitrary overrides',()=>{
  assert.equal(apiBaseFor(location),base);assert.throws(()=>apiBaseFor(new URL('https://example.test')));
  for(const value of ['https://evil.test/api/v1','javascript:alert(1)','http://u:p@localhost:3000/api/v1','http://localhost:3000/api/v1?x=1'])assert.throws(()=>validateApiBase(value,location));
  assert.throws(()=>createTransport('https://evil.test/api/v1',{location}));
  for(const path of ['//evil.test/x','/../auth','/../../x','/x#fragment','/\\evil.test'])assert.throws(()=>apiUrl(base,path));
});
test('unsafe external URLs are rejected and HTML is escaped',()=>{
  for(const url of ['javascript:alert(1)','data:text/html,hi','//example.test','https://user:pass@example.test'])assert.equal(safeUrl(url),null);
  assert.equal(safeUrl('https://example.test/a'),'https://example.test/a');assert.equal(esc('<img x="y">&\''),'&lt;img x=&quot;y&quot;&gt;&amp;&#39;');
  assert.ok(!errorBox({message:'<script>',requestId:'<id>'}).includes('<script>'));
});
test('route parsing preserves hash routes and handles malformed encoding',()=>{
  assert.deepEqual(parseRoute('#/village/beita'),{page:'village',slug:'beita'});
  assert.equal(parseRoute('#/village/%E0%A4%A').page,'notFound');assert.equal(parseRoute('#/unknown').page,'notFound');assert.equal(parseRoute('#/villages/extra').page,'notFound');
  assert.equal(parseRoute('#/villages?search=beita').params.get('search'),'beita');
});
for(const kind of ['route','search'])test(`stale ${kind} completion cannot pass disposed lifecycle`,async()=>{
  const scope=createScope(),gate=deferred();let rendered=false,cleaned=false;scope.cleanup(()=>cleaned=true);
  const old=(async()=>{await gate.promise;scope.check();rendered=true;})();scope.dispose();gate.resolve();
  await assert.rejects(old,{name:'AbortError'});assert.equal(rendered,false);assert.equal(cleaned,true);
});
test('tab generations only allow current completion',async()=>{
  const tabs=latestOnly(),a=deferred(),b=deferred();let value;
  const first=tabs.next();const old=a.promise.then(()=>{if(first())value='old';});
  const second=tabs.next();const current=b.promise.then(()=>{if(second())value='new';});
  b.resolve();await current;a.resolve();await old;assert.equal(value,'new');
});
test('duplicate form submission is suppressed and errors release lock',async()=>{
  const gate=deferred();let calls=0;const submit=submitOnce(async()=>{calls++;await gate.promise;throw Error('synthetic');});
  const first=submit();await submit();assert.equal(calls,1);gate.resolve();await assert.rejects(first);await assert.rejects(submit());assert.equal(calls,2);
});
test('forms enforce trimmed required names and UTF-8 bcrypt byte boundary',()=>{
  assert.throws(()=>validateForm({email:'a@b.test',fullName:'  ',password:'12345678'},'register'),{status:400});
  assert.throws(()=>validateForm({email:'a@b.test',fullName:'A',password:'ع'.repeat(37)},'register'),{status:400});
  validateForm({email:'a@b.test',fullName:'A',password:'ع'.repeat(36)},'register');
  assert.throws(()=>validateForm({name:' ',language:'ar',nameType:'FORMER'},'name'),{status:400});
});
test('all existing page factories expose complete route implementations',()=>{
  assert.deepEqual(Object.keys(createPages({})),['home','villages','village','about']);
  assert.deepEqual(Object.keys(createAuthPages({})),['login','register']);
});

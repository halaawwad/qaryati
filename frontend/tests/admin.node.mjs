import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createAdminPages, usersQuery } from '../js/admin-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const UID='00000000-0000-4000-8000-0000000000aa';
const USER={id:UID,email:'editor@example.test',fullName:'Editor',role:'EDITOR',isActive:true,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
function fixture(t,{role='ADMIN',me='admin',user=USER,request,confirm=()=>true}={}) {
  const dom=domFixture(),calls=[],scope=createScope();let reloads=0;
  const pages=createAdminPages({root:dom.root,scope,confirm,reload:()=>{reloads++;},session:{user:()=>role?{id:me,role}:null,current:()=>({id:'s'})},request:async(path,o={})=>{
    calls.push({path,...o});if(request){const r=await request(path,o);if(r!==undefined)return r;}
    if(o.method)return {data:user};
    if(path.startsWith('/users/'))return {data:user};
    return {data:[user],meta:{page:1,totalPages:1,total:1,hasNextPage:false,hasPrevPage:false}};
  }});
  t.after(()=>{scope.dispose();dom.restore();});
  return {...dom,pages,calls,reloads:()=>reloads,writes:()=>calls.filter(c=>c.method)};
}
test('admin routes and filter query use only supported parameters',()=>{
  assert.equal(parseRoute('#/admin/users?role=EDITOR').page,'adminUsers');
  assert.deepEqual(parseRoute('#/admin/user/'+UID),{page:'adminUser',slug:UID});
  assert.equal(usersQuery(new URLSearchParams('role=GUEST&isActive=yes&q=%20ali%20&sort=password')).toString(),'q=ali');
  assert.equal(usersQuery(new URLSearchParams('role=REVIEWER&isActive=false')).toString(),'role=REVIEWER&isActive=false');
});
test('non-admins never call the users API',async t=>{
  for(const role of [null,'EDITOR','REVIEWER']){const f=fixture(t,{role});await f.pages.adminUsers(new URLSearchParams());await f.pages.adminUser(UID);assert.equal(f.calls.length,0);}
});
test('list requests /users with filters and escapes values',async t=>{
  const f=fixture(t,{user:{...USER,fullName:'<script>x</script>'}});
  await f.pages.adminUsers(new URLSearchParams('role=EDITOR'));
  assert.equal(f.calls[0].path,'/users?role=EDITOR&page=1&limit=20');
  assert.ok(!f.nodes.get('userList').innerHTML.includes('<script>'));
});
test('role change confirms, sends only role, and refreshes',async t=>{
  let asked=0;const f=fixture(t,{confirm:()=>(asked++,true)});
  await f.pages.adminUser(UID);
  f.nodes.get('roleForm').elements.namedItem('role').value='REVIEWER';
  await f.nodes.get('roleForm').fire('submit');await flush();
  assert.equal(asked,1);assert.deepEqual(f.writes()[0],{path:`/users/${UID}/role`,method:'PATCH',body:{role:'REVIEWER'},signal:f.writes()[0].signal,retryAuth:false});
  assert.equal(f.reloads(),1);
});
test('unchanged role and declined confirmation send nothing',async t=>{
  const f=fixture(t,{confirm:()=>false});await f.pages.adminUser(UID);
  await f.nodes.get('roleForm').fire('submit');await flush();
  f.nodes.get('roleForm').elements.namedItem('role').value='ADMIN';await f.nodes.get('roleForm').fire('submit');await flush();
  await f.buttons.find(b=>b.dataset.userStatus).fire('click');await flush();
  assert.equal(f.writes().length,0);
});
test('deactivation sends isActive=false; LAST_ADMIN is shown and locks further writes',async t=>{
  const f=fixture(t,{request:(p,o)=>{if(o.method)throw new ApiError(409,'LAST_ADMIN');}});
  await f.pages.adminUser(UID);
  const button=f.buttons.find(b=>b.dataset.userStatus);
  await button.fire('click');await flush();
  assert.deepEqual(f.writes()[0].body,{isActive:false});
  assert.match(f.nodes.get('userMsg').innerHTML,/مدير نشط/);
  await button.fire('click');await flush();assert.equal(f.writes().length,1);
});
test('admins cannot modify themselves from the UI',async t=>{
  const f=fixture(t,{me:UID});await f.pages.adminUser(UID);
  assert.ok(!f.root.innerHTML.includes('roleForm'));assert.ok(!f.buttons.some(b=>b.dataset.userStatus));
});

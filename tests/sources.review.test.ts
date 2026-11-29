import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ lock: vi.fn(), read: vi.fn(), update: vi.fn(), audit: vi.fn(), transaction: vi.fn() }));
vi.mock('../src/shared/db.js', () => ({ prisma: { $transaction: m.transaction } }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));
const id='11111111-1111-4111-8111-111111111111', actor='22222222-2222-4222-8222-222222222222';
const secret='source-review-fixture-secret-at-least-32-characters';
let app: Express;
let row: { id:string; title:string; sourceType:string; author:null; publisher:null; year:null; url:string; citationText:null; verificationStatus:string; version:number; createdAt:Date; updatedAt:Date };
const tx={ $queryRaw:m.lock, source:{findFirst:m.read,update:m.update}, auditLog:{create:m.audit} };
beforeAll(async()=>{vi.stubEnv('NODE_ENV','test');vi.stubEnv('LOG_LEVEL','silent');vi.stubEnv('DATABASE_URL','postgresql://fixture:fixture@127.0.0.1:1/fixture');vi.stubEnv('REDIS_URL','redis://127.0.0.1:1');vi.stubEnv('JWT_ACCESS_SECRET',secret);app=(await import('../src/app.js')).createApp();});
beforeEach(()=>{vi.resetAllMocks();row={id,title:'Fictional',sourceType:'BOOK',author:null,publisher:null,year:null,url:'https://example.org/report?token=fixture#fragment',citationText:null,verificationStatus:'PENDING',version:1,createdAt:new Date('2026-01-01T00:00:00Z'),updatedAt:new Date('2026-01-01T00:00:00Z')};m.transaction.mockImplementation((fn:(client:typeof tx)=>Promise<unknown>)=>fn(tx));m.lock.mockResolvedValue([{id}]);m.read.mockImplementation(async()=>({...row}));m.update.mockImplementation(async({data})=>({...row,verificationStatus:data.verificationStatus,version:row.version+1}));m.audit.mockResolvedValue({id:'audit'});});
function post(action:string, role:string|null='REVIEWER',body:unknown={expectedVersion:1},sourceId=id){let q=request(app).post(`/api/v1/sources/${sourceId}/${action}`).set('X-Request-Id','fixture-request');if(role)q=q.set('Authorization',`Bearer ${jwt.sign({role},secret,{subject:actor})}`);return q.send(body);}
describe('Source review',()=>{
 it.each([['verify','PENDING','VERIFIED'],['verify','REJECTED','VERIFIED'],['reject','PENDING','REJECTED'],['reject','VERIFIED','REJECTED']] as const)('%s transitions %s to %s',async(action,from,to)=>{row.verificationStatus=from;const res=await post(action);expect(res.status).toBe(200);expect(res.body.data).toMatchObject({verificationStatus:to,version:2});expect(m.audit).toHaveBeenCalledOnce();expect(m.audit.mock.calls[0]?.[0].data).toMatchObject({entityType:'Source',entityId:id,actorId:actor,requestId:'fixture-request',action:to==='VERIFIED'?'VERIFY':'REJECT',before:{verificationStatus:from,url:'https://example.org/report'},after:{verificationStatus:to,url:'https://example.org/report'}});});
 it.each(['REVIEWER','ADMIN'])('allows %s',async role=>{expect((await post('verify',role)).status).toBe(200);});
 it('rejects unauthenticated, editor, malformed UUID, and invalid bodies before writes',async()=>{expect((await post('verify',null)).status).toBe(401);expect((await post('verify','EDITOR')).status).toBe(403);expect((await post('verify','ADMIN',{expectedVersion:1},'invalid')).status).toBe(400);for(const body of [{},{expectedVersion:0},{expectedVersion:2147483648},{expectedVersion:1,extra:true}])expect((await post('verify','ADMIN',body)).status).toBe(400);expect(m.lock).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled();});
 it('returns 404 for unavailable sources',async()=>{m.lock.mockResolvedValue([]);expect((await post('verify')).status).toBe(404);expect(m.update).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled();});
 it.each([['verify','VERIFIED'],['reject','REJECTED']] as const)('treats matching %s as a no-op after version check',async(action,status)=>{row.verificationStatus=status;expect((await post(action,'ADMIN',{expectedVersion:2})).status).toBe(409);expect((await post(action,'ADMIN')).status).toBe(200);expect(m.update).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled();});
 it('rejects exhaustion for a change but allows a matching no-op',async()=>{row.version=2147483647;expect((await post('verify','ADMIN',{expectedVersion:row.version})).status).toBe(409);row.verificationStatus='VERIFIED';expect((await post('verify','ADMIN',{expectedVersion:row.version})).status).toBe(200);expect(m.audit).not.toHaveBeenCalled();});
 it('maps a failed conditional update to conflict without audit',async()=>{m.update.mockRejectedValue({code:'P2025'});expect((await post('verify')).status).toBe(409);expect(m.audit).not.toHaveBeenCalled();});
});

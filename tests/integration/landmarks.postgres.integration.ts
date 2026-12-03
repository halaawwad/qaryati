import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import type { Express } from 'express';
import type { PrismaClient, Role } from '@prisma/client';
import type { Redis } from 'ioredis';
import { validateLandmarksTarget } from '../../scripts/landmarks-integration-safety.mjs';

let db: PrismaClient;
let appDb: PrismaClient;
let cache: Redis;
let app: Express;
let villageId: string;
let sourceId: string;
let governorateId: string;
const actors = {} as Record<Role | 'OTHER_EDITOR', { id: string; token: string }>;
beforeAll(async () => {
  const { token, name } = validateLandmarksTarget(process.env);
  const { PrismaClient } = await import('@prisma/client');
  db = new PrismaClient({ log: [] });
  expect(await db.$queryRaw`SELECT current_database() AS database, current_user AS username`).toEqual([{ database: name, username: name }]);
  expect(await db.$queryRaw`SELECT shobj_description(oid, 'pg_database') AS token FROM pg_database WHERE datname = current_database()`).toEqual([{ token }]);
  const { Redis } = await import('ioredis');
  cache = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null });
  await cache.connect();
  expect(await cache.get('landmarks-integration-guard')).toBe(token);
  // All writes and failure injection occur only after both disposable identities are verified.
  await db.$executeRawUnsafe(`CREATE FUNCTION landmarks_reject_test_audit() RETURNS trigger AS $$
    BEGIN
      IF NEW.request_id LIKE 'landmarks-audit-fail-%' THEN RAISE EXCEPTION 'Synthetic audit failure'; END IF;
      RETURN NEW;
    END; $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe(`CREATE TRIGGER landmarks_test_audit_failure BEFORE INSERT ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION landmarks_reject_test_audit()`);
  for (const key of ['EDITOR', 'OTHER_EDITOR', 'REVIEWER', 'ADMIN'] as const) {
    const role = key === 'OTHER_EDITOR' ? 'EDITOR' : key;
    const user = await db.user.create({ data: { email: `${randomUUID()}@landmarks.invalid`, fullName: 'Synthetic actor', passwordHash: 'unused', role } });
    actors[key] = { id: user.id, token: jwt.sign({ role }, process.env.JWT_ACCESS_SECRET!, { subject: user.id, expiresIn: '10m' }) };
  }
  governorateId = (await db.governorate.create({ data: { code: randomUUID(), nameAr: `Synthetic ${randomUUID()}`, nameEn: `Synthetic ${randomUUID()}` } })).id;
  app = (await import('../../src/app.js')).createApp();
  appDb = (await import('../../src/shared/db.js')).prisma;
}, 30000);
beforeEach(async () => {
  villageId = (await db.village.create({ data: { slug: `landmarks-${randomUUID()}`, nameAr: 'Synthetic village', governorateId } })).id;
  sourceId = (await db.source.create({ data: { title: 'Synthetic source', sourceType: 'BOOK' } })).id;
});
afterAll(async () => {
  // Attempt every disconnect even if another cleanup step fails. The central
  // runner removes the entire owned database/cache, including fixtures/triggers.
  const cleanup = await Promise.allSettled([
    (async () => { if (appDb) await appDb.$disconnect(); })(),
    (async () => { if (app) (await import('../../src/shared/cache.js')).redis.disconnect(); })(),
    (async () => { cache?.disconnect(); })(),
    (async () => { if (db) await db.$disconnect(); })(),
  ]);
  const failures = cleanup.filter(result => result.status === 'rejected');
  if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Landmark fixture disconnect failed');
});
function call(method: 'post' | 'patch' | 'delete', id?: string, actor: keyof typeof actors = 'EDITOR') {
  return request(app)[method](method === 'post' ? `/api/v1/villages/${villageId}/landmarks` : `/api/v1/landmarks/${id}`)
    .set('Authorization', `Bearer ${actors[actor].token}`);
}
const body = () => ({ nameAr: 'Synthetic landmark', landmarkType: 'OTHER', sourceId });
async function create(actor: keyof typeof actors = 'EDITOR') {
  const response = await call('post', undefined, actor).send(body());
  expect(response.status).toBe(201);
  return response.body.data as { id: string; version: number };
}
const row = (id: string) => db.landmark.findUniqueOrThrow({ where: { id } });
// ID order only makes whole-history comparisons stable; it never implies chronology.
const audits = (id: string) => db.auditLog.findMany({ where: { entityType: 'Landmark', entityId: id }, orderBy: { id: 'asc' } });

describe('landmarks PostgreSQL CRUD and transaction integrity', () => {
  it.each(['EDITOR', 'REVIEWER', 'ADMIN'] as const)('CREATE as %s persists fields, attribution and exactly one audit', async actor => {
    const input = { ...body(), nameEn: 'Synthetic spring', description: 'Documented fixture',
      latitude: 31.123456, longitude: 35.654321 };
    const requestId = randomUUID();
    const response = await call('post', undefined, actor).set('X-Request-Id', requestId).send(input);
    expect(response.status).toBe(201);
    const id: string = response.body.data.id;
    const stored = await row(id);
    expect(stored).toMatchObject({ ...input, latitude: expect.anything(), longitude: expect.anything(), villageId,
      verificationStatus: 'PENDING', version: 1, createdById: actors[actor].id, updatedById: actors[actor].id,
      deletedAt: null, createdAt: expect.any(Date), updatedAt: expect.any(Date) });
    expect(stored.latitude?.toNumber()).toBe(input.latitude);
    expect(stored.longitude?.toNumber()).toBe(input.longitude);
    expect(await db.landmark.count({ where: { villageId } })).toBe(1);
    expect(await audits(id)).toEqual([expect.objectContaining({ entityId: id, action: 'CREATE', actorId: actors[actor].id,
      requestId, before: null, after: expect.objectContaining({ ...input, id, villageId, verificationStatus: 'PENDING', version: 1 }) })]);
    expect((await request(app).get(`/api/v1/landmarks/${id}`)).body.data).toMatchObject({ ...input, id, version: 1 });
  });

  it.each(['missing village', 'deleted village', 'missing source', 'deleted source'] as const)
    ('CREATE rejects %s without partial content or audit writes', async invalid => {
      const targetVillage = invalid === 'missing village' ? randomUUID() : villageId;
      const targetSource = invalid === 'missing source' ? randomUUID() : sourceId;
      if (invalid === 'deleted village') await db.village.update({ where: { id: villageId }, data: { deletedAt: new Date() } });
      if (invalid === 'deleted source') await db.source.update({ where: { id: sourceId }, data: { deletedAt: new Date() } });
      const count = await db.landmark.count();
      const auditCount = await db.auditLog.count({ where: { entityType: 'Landmark' } });
      const requestId = randomUUID();
      const response = await request(app).post(`/api/v1/villages/${targetVillage}/landmarks`)
        .set('Authorization', `Bearer ${actors.EDITOR.token}`).set('X-Request-Id', requestId)
        .send({ ...body(), sourceId: targetSource });
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
      expect(await db.landmark.count()).toBe(count);
      expect(await db.auditLog.count({ where: { entityType: 'Landmark' } })).toBe(auditCount);
      expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
    });

  it.each(['EDITOR', 'REVIEWER', 'ADMIN'] as const)('PATCH as %s increments once, resets PENDING and audits snapshots', async actor => {
    const item = await create();
    if (actor !== 'EDITOR') await db.landmark.update({ where: { id: item.id }, data: { verificationStatus: 'VERIFIED' } });
    const before = await row(item.id);
    const requestId = randomUUID();
    const response = await call('patch', item.id, actor).set('X-Request-Id', requestId).send({ version: 1, nameEn: 'Updated' });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ id: item.id, nameEn: 'Updated', version: 2, verificationStatus: 'PENDING', sourceId });
    const after = await row(item.id);
    expect(after).toEqual({ ...before, nameEn: 'Updated', version: 2, verificationStatus: 'PENDING',
      updatedById: actors[actor].id, updatedAt: expect.any(Date) });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([expect.objectContaining({ requestId, actorId: actors[actor].id,
      before: expect.objectContaining({ id: item.id, sourceId, nameEn: null, version: 1, verificationStatus: before.verificationStatus }),
      after: expect.objectContaining({ id: item.id, sourceId, nameEn: 'Updated', version: 2, verificationStatus: 'PENDING' }) })]);
  });

  it('PATCH rejects a stale version without mutation or additional audits', async () => {
    const item = await create();
    expect((await call('patch', item.id).send({ version: 1, nameEn: 'Winner' })).status).toBe(200);
    const before = await row(item.id); const history = await audits(item.id); const requestId = randomUUID();
    const response = await call('patch', item.id).set('X-Request-Id', requestId).send({ version: 1, nameEn: 'Stale' });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({ code: 'VERSION_CONFLICT', details: [{ field: 'version', message: 'Current version is 2' }] });
    expect(await row(item.id)).toEqual(before);
    expect(await audits(item.id)).toEqual(history);
    expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
  });

  it.each(['other owner', 'no owner', 'VERIFIED', 'REJECTED'] as const)('PATCH enforces editor restriction: %s', async restriction => {
    const item = await create();
    if (restriction === 'no owner') await db.landmark.update({ where: { id: item.id }, data: { createdById: null } });
    if (restriction === 'VERIFIED' || restriction === 'REJECTED') {
      await db.landmark.update({ where: { id: item.id }, data: { verificationStatus: restriction } });
    }
    const before = await row(item.id); const history = await audits(item.id); const requestId = randomUUID();
    const response = await call('patch', item.id, restriction === 'other owner' ? 'OTHER_EDITOR' : 'EDITOR')
      .set('X-Request-Id', requestId).send({ version: 1, nameEn: 'Forbidden' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe(restriction === 'VERIFIED' || restriction === 'REJECTED'
      ? 'CHANGE_REQUEST_REQUIRED' : 'LANDMARK_EDIT_FORBIDDEN');
    expect(await row(item.id)).toEqual(before);
    expect(await audits(item.id)).toEqual(history);
    expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
  });

  it.each([false, true])('PATCH preserves a deleted existing source when explicitly resent = %s', async resend => {
    const item = await create();
    await db.source.update({ where: { id: sourceId }, data: { deletedAt: new Date() } });
    const requestId = randomUUID();
    const response = await call('patch', item.id).set('X-Request-Id', requestId)
      .send({ version: 1, nameEn: 'Unrelated edit', ...(resend ? { sourceId } : {}) });
    expect(response.status).toBe(200);
    expect(await row(item.id)).toMatchObject({ sourceId, nameEn: 'Unrelated edit', version: 2 });
    expect(await db.source.findUniqueOrThrow({ where: { id: sourceId } })).toMatchObject({ deletedAt: expect.any(Date) });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([expect.objectContaining({ requestId,
      before: expect.objectContaining({ sourceId, version: 1 }), after: expect.objectContaining({ sourceId, version: 2 }) })]);
  });

  it('PATCH replaces attribution with an active source and audits both references', async () => {
    const item = await create();
    const replacement = await db.source.create({ data: { title: `Replacement ${randomUUID()}`, sourceType: 'BOOK' } });
    const requestId = randomUUID();
    const response = await call('patch', item.id).set('X-Request-Id', requestId).send({ version: 1, sourceId: replacement.id });
    expect(response.status).toBe(200);
    expect(await row(item.id)).toMatchObject({ sourceId: replacement.id, version: 2 });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([expect.objectContaining({ requestId,
      before: expect.objectContaining({ sourceId, version: 1 }), after: expect.objectContaining({ sourceId: replacement.id, version: 2 }) })]);
  });

  it('PATCH rejects a deleted replacement source without mutation or audit', async () => {
    const item = await create();
    const replacement = await db.source.create({ data: { title: `Deleted ${randomUUID()}`, sourceType: 'BOOK', deletedAt: new Date() } });
    const before = await row(item.id); const history = await audits(item.id); const requestId = randomUUID();
    const response = await call('patch', item.id).set('X-Request-Id', requestId).send({ version: 1, sourceId: replacement.id });
    expect(response.status).toBe(404); expect(response.body.error.code).toBe('NOT_FOUND');
    expect(await row(item.id)).toEqual(before); expect(await audits(item.id)).toEqual(history);
    expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
  });

  it.each(['post', 'patch', 'delete'] as const)('rolls back %s completely when the PostgreSQL audit trigger rejects insertion', async method => {
    const item = method === 'post' ? undefined : await create();
    const before = item ? await row(item.id) : undefined;
    const history = item ? await audits(item.id) : undefined;
    const count = await db.landmark.count({ where: { villageId } });
    const auditCount = await db.auditLog.count({ where: { entityType: 'Landmark' } });
    const requestId = `landmarks-audit-fail-${randomUUID()}`;
    const req = call(method, item?.id, 'ADMIN').set('X-Request-Id', requestId);
    const response = await (method === 'delete' ? req : req.send(method === 'post' ? body() : { version: 1, nameEn: 'Rollback' }));
    expect(response.status).toBe(500); expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(await db.landmark.count({ where: { villageId } })).toBe(count);
    expect(await db.auditLog.count({ where: { entityType: 'Landmark' } })).toBe(auditCount);
    expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
    if (item) { expect(await row(item.id)).toEqual(before); expect(await audits(item.id)).toEqual(history); }
  });

  it('DELETE preserves the physical row and relationships, hides public reads, and audits only once', async () => {
    const item = await create(); const before = await row(item.id); const requestId = randomUUID();
    const response = await call('delete', item.id, 'ADMIN').set('X-Request-Id', requestId);
    expect(response.status).toBe(204); expect(response.text).toBe('');
    const after = await row(item.id);
    expect(after).toEqual({ ...before, deletedAt: expect.any(Date), updatedAt: expect.any(Date), updatedById: actors.ADMIN.id });
    expect(await db.landmark.count({ where: { id: item.id, villageId, sourceId, createdById: actors.EDITOR.id } })).toBe(1);
    expect(await db.village.findUnique({ where: { id: villageId } })).not.toBeNull();
    expect(await db.source.findUnique({ where: { id: sourceId } })).not.toBeNull();
    expect((await request(app).get(`/api/v1/landmarks/${item.id}`)).status).toBe(404);
    const list = await request(app).get(`/api/v1/villages/${villageId}/landmarks`);
    expect(list.status).toBe(200); expect(list.body.data).toEqual([]); expect(list.body.meta.total).toBe(0);
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'DELETE')).toEqual([expect.objectContaining({ requestId, actorId: actors.ADMIN.id,
      before: expect.objectContaining({ id: item.id, villageId, sourceId, nameAr: before.nameAr, version: 1, deletedAt: null }),
      after: expect.objectContaining({ id: item.id, villageId, sourceId, nameAr: before.nameAr, version: 1, deletedAt: after.deletedAt!.toISOString() }) })]);
    const repeatedId = randomUUID();
    const repeated = await call('delete', item.id, 'ADMIN').set('X-Request-Id', repeatedId);
    expect(repeated.status).toBe(404); expect(repeated.body.error.code).toBe('NOT_FOUND');
    expect(await row(item.id)).toEqual(after); expect(await audits(item.id)).toEqual(entries);
    expect(await db.auditLog.count({ where: { requestId: repeatedId } })).toBe(0);
  });
});

describe('landmarks concurrent PostgreSQL writes', () => {
  // Dispatch together, as in the other content suites; assert serialized outcomes
  // without assuming which request obtains the row lock first or using sleeps.
  it('allows one PATCH winner and one VERSION_CONFLICT for the same version', async () => {
    const item = await create();
    const requestIds = [randomUUID(), randomUUID()];
    const results = await Promise.all(requestIds.map((requestId, index) => call('patch', item.id, 'ADMIN')
      .set('X-Request-Id', requestId).send({ version: 1, nameEn: `Contender ${index}` })));
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    const winnerIndex = results.findIndex(result => result.status === 200);
    const loserIndex = 1 - winnerIndex;
    expect(results[loserIndex]!.body.error.code).toBe('VERSION_CONFLICT');
    const nameEn = `Contender ${winnerIndex}`;
    expect(await row(item.id)).toMatchObject({ nameEn, version: 2, verificationStatus: 'PENDING', deletedAt: null, updatedById: actors.ADMIN.id });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([expect.objectContaining({ requestId: requestIds[winnerIndex],
      before: expect.objectContaining({ version: 1, nameEn: null }), after: expect.objectContaining({ version: 2, nameEn }) })]);
    expect(await db.auditLog.count({ where: { requestId: requestIds[loserIndex] } })).toBe(0);
  });

  it('accepts only valid PATCH/DELETE serialization with the actual deletion snapshot', async () => {
    const item = await create(); const editId = randomUUID(); const deleteId = randomUUID();
    const [edit, deletion] = await Promise.all([
      call('patch', item.id, 'ADMIN').set('X-Request-Id', editId).send({ version: 1, nameEn: 'Concurrent edit' }),
      call('delete', item.id, 'ADMIN').set('X-Request-Id', deleteId),
    ]);
    expect(deletion.status).toBe(204); expect([200, 404]).toContain(edit.status);
    const version = edit.status === 200 ? 2 : 1;
    const nameEn = edit.status === 200 ? 'Concurrent edit' : null;
    const stored = await row(item.id);
    expect(stored).toMatchObject({ version, nameEn, villageId, sourceId, deletedAt: expect.any(Date), updatedById: actors.ADMIN.id });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(edit.status === 200 ? 3 : 2);
    expect(entries.filter(entry => entry.action === 'DELETE')).toEqual([expect.objectContaining({ requestId: deleteId,
      before: expect.objectContaining({ version, nameEn, deletedAt: null }),
      after: expect.objectContaining({ version, nameEn, deletedAt: stored.deletedAt!.toISOString() }) })]);
    if (edit.status === 200) {
      expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([expect.objectContaining({ requestId: editId,
        before: expect.objectContaining({ version: 1, nameEn: null }), after: expect.objectContaining({ version: 2, nameEn }) })]);
    } else {
      expect(edit.body.error.code).toBe('NOT_FOUND');
      expect(entries.filter(entry => entry.action === 'UPDATE')).toEqual([]);
      expect(await db.auditLog.count({ where: { requestId: editId } })).toBe(0);
    }
    expect((await request(app).get(`/api/v1/landmarks/${item.id}`)).status).toBe(404);
  });

  it('allows exactly one concurrent DELETE and one DELETE audit', async () => {
    const item = await create(); const before = await row(item.id); const requestIds = [randomUUID(), randomUUID()];
    const results = await Promise.all(requestIds.map(requestId => call('delete', item.id, 'ADMIN').set('X-Request-Id', requestId)));
    expect(results.map(result => result.status).sort()).toEqual([204, 404]);
    const winnerIndex = results.findIndex(result => result.status === 204);
    expect(results[1 - winnerIndex]!.body.error.code).toBe('NOT_FOUND');
    const stored = await row(item.id);
    expect(stored).toEqual({ ...before, deletedAt: expect.any(Date), updatedAt: expect.any(Date), updatedById: actors.ADMIN.id });
    const entries = await audits(item.id);
    expect(entries).toHaveLength(2);
    expect(entries.filter(entry => entry.action === 'DELETE')).toEqual([expect.objectContaining({ requestId: requestIds[winnerIndex],
      before: expect.objectContaining({ version: 1, deletedAt: null }),
      after: expect.objectContaining({ version: 1, deletedAt: stored.deletedAt!.toISOString() }) })]);
    expect(await db.auditLog.count({ where: { requestId: requestIds[1 - winnerIndex] } })).toBe(0);
  });
});


// Real HTTP, PostgreSQL row locks and failure injection; no mocked transaction assertions.
describe('landmarks verification and rejection', () => {
  const review = (id: string, operation: 'verify' | 'reject', actor: 'ADMIN' | 'REVIEWER' | 'EDITOR' = 'REVIEWER') =>
    request(app).post('/api/v1/landmarks/' + id + '/' + operation).set('Authorization', 'Bearer ' + actors[actor].token);
  for (const operation of ['verify', 'reject'] as const) {
    const target = operation === 'verify' ? 'VERIFIED' : 'REJECTED';
    for (const role of ['REVIEWER', 'ADMIN'] as const) {
      it.each(['PENDING', 'VERIFIED', 'REJECTED'] as const)(operation + ' as ' + role + ' from %s increments once and audits, including repeats', async previous => {
        const item = await create();
        await db.landmark.update({ where: { id: item.id }, data: { verificationStatus: previous, updatedAt: new Date(0) } });
        const before = await row(item.id);
        const requestId = randomUUID();
        const response = await review(item.id, operation, role).set('X-Request-Id', requestId).send({ version: 1 });
        expect(response.status).toBe(200);
        expect(response.body.data).toMatchObject({ id: item.id, version: 2, verificationStatus: target });
        expect(response.body.data).not.toHaveProperty('updatedById');
        expect(response.body.data).not.toHaveProperty('deletedAt');
        const after = await row(item.id);
        expect(after).toEqual({ ...before, verificationStatus: target, version: 2, updatedById: actors[role].id, updatedAt: expect.any(Date) });
        expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
        const entries = await audits(item.id);
        expect(entries).toHaveLength(2);
        expect(entries.filter(entry => entry.action === operation.toUpperCase() && entry.requestId === requestId))
          .toEqual([expect.objectContaining({ entityId: item.id, action: operation.toUpperCase(), actorId: actors[role].id, requestId,
            before: expect.objectContaining({ verificationStatus: previous, version: 1, updatedById: before.updatedById }),
            after: expect.objectContaining({ verificationStatus: target, version: 2, updatedById: actors[role].id }) })]);
        expect((await request(app).get('/api/v1/landmarks/' + item.id)).body.data.verificationStatus).toBe(target);
        const list = await request(app).get('/api/v1/villages/' + villageId + '/landmarks').query({ verificationStatus: target });
        expect(list.status).toBe(200); expect(list.body.data.map((x: {id: string}) => x.id)).toContain(item.id);
      });
    }
    it(operation + ' enforces authentication and role before body validation', async () => {
      const item = await create();
      const url = '/api/v1/landmarks/' + item.id + '/' + operation;
      expect((await request(app).post(url).send({})).status).toBe(401);
      expect((await request(app).post(url).set('Authorization', 'Bearer invalid').send({ version: 1 })).status).toBe(401);
      expect((await review(item.id, operation, 'EDITOR').send({})).status).toBe(403);
      expect(await audits(item.id)).toHaveLength(1);
    });
    it.each([{}, {version: 0}, {version: -1}, {version: 1.5}, {version: '1'}, {version: null}, {version: 2147483647}, {version: 1, verificationStatus: 'VERIFIED'}, {version: 1, updatedById: 'spoof'}])
      (operation + ' rejects invalid/unknown review body %j', async input => {
        const item = await create(); const before = await row(item.id);
        const response = await review(item.id, operation).send(input);
        expect(response.status).toBe(400); expect(response.body.error.code).toBe('VALIDATION_ERROR');
        expect(await row(item.id)).toEqual(before); expect(await audits(item.id)).toHaveLength(1);
      });
    it(operation + ' validates UUID and hides missing/deleted records and deleted parents', async () => {
      expect((await review('invalid', operation).send({version: 1})).status).toBe(400);
      expect((await review(randomUUID(), operation).send({version: 1})).status).toBe(404);
      const deleted = await create();
      await db.landmark.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } });
      expect((await review(deleted.id, operation).send({version: 1})).status).toBe(404);
      const child = await create();
      await db.village.update({ where: { id: villageId }, data: { deletedAt: new Date() } });
      expect((await review(child.id, operation).send({version: 1})).status).toBe(404);
      expect(await audits(child.id)).toHaveLength(1);
    });
    it(operation + ' returns VERSION_CONFLICT without writing for stale versions', async () => {
      const item = await create(); const before = await row(item.id);
      const response = await review(item.id, operation).send({version: 2});
      expect(response.status).toBe(409); expect(response.body.error.code).toBe('VERSION_CONFLICT');
      expect(await row(item.id)).toEqual(before); expect(await audits(item.id)).toHaveLength(1);
    });
    it(operation + ' rolls back status, version, actor and timestamp when the real audit insert fails', async () => {
      const item = await create(); const before = await row(item.id);
      const response = await review(item.id, operation).set('X-Request-Id', 'landmarks-audit-fail-' + randomUUID()).send({version: 1});
      expect(response.status).toBe(500); expect(response.body.error.code).toBe('INTERNAL_ERROR');
      expect(await row(item.id)).toEqual(before); expect(await audits(item.id)).toHaveLength(1);
      expect((await review(item.id, operation).send({version: 1})).status).toBe(200);
    });
  }
  it.each([['verify', 'verify'], ['reject', 'reject'], ['verify', 'reject']] as const)('concurrent %s/%s permits only one versioned review and one audit', async (first, second) => {
    const item = await create();
    const results = await Promise.all([review(item.id, first).send({version: 1}), review(item.id, second, 'ADMIN').send({version: 1})]);
    expect(results.map(x => x.status).sort()).toEqual([200, 409]);
    expect(await row(item.id)).toMatchObject({version: 2, verificationStatus: results.find(x => x.status === 200)!.body.data.verificationStatus});
    expect(await audits(item.id)).toHaveLength(2);
  });
});

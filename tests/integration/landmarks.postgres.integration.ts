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
  if (appDb) await appDb.$disconnect();
  if (app) (await import('../../src/shared/cache.js')).redis.disconnect();
  cache?.disconnect();
  if (db) await db.$disconnect();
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
const audits = (id: string) => db.auditLog.findMany({ where: { entityType: 'Landmark', entityId: id }, orderBy: { createdAt: 'asc' } });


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
        expect(entries[1]).toMatchObject({ entityId: item.id, action: operation.toUpperCase(), actorId: actors[role].id, requestId,
          before: { verificationStatus: previous, version: 1, updatedById: before.updatedById },
          after: { verificationStatus: target, version: 2, updatedById: actors[role].id } });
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

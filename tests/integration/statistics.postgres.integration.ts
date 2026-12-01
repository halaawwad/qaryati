import { randomUUID } from 'node:crypto';
import { FacilityType, LandmarkType, PrismaClient, VerificationStatus } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { validateStatisticsTarget } from '../../scripts/statistics-integration-safety.mjs';

let db: PrismaClient;
let app: Express;
let appDb: PrismaClient;
let cache: Redis;
let villageId: string;
let emptyId: string;
let deletedId: string;
let auditCount: number;
beforeAll(async () => {
  const { token, name } = validateStatisticsTarget(process.env);
  db = new PrismaClient({ log: [] });
  expect(await db.$queryRaw`SELECT current_database() AS database, current_user AS username`).toEqual([{ database: name, username: name }]);
  expect(await db.$queryRaw`SELECT shobj_description(oid, 'pg_database') AS token FROM pg_database WHERE datname = current_database()`).toEqual([{ token }]);
  const { Redis } = await import('ioredis');
  cache = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null });
  await cache.connect(); expect(await cache.get('statistics-integration-guard')).toBe(token);
  // No fixture writes until disposable database AND Redis ownership are established.
  const governorate = await db.governorate.create({ data: { code: randomUUID(), nameAr: 'Synthetic statistics', nameEn: 'Synthetic statistics' } });
  async function village(deleted = false) {
    return (await db.village.create({ data: { slug: randomUUID(), nameAr: 'Synthetic', governorateId: governorate.id,
      ...(deleted ? { deletedAt: new Date() } : {}) } })).id;
  }
  villageId = await village(); emptyId = await village(); deletedId = await village(true);
  const otherId = await village();
  const statuses = Object.values(VerificationStatus);
  await db.landmark.createMany({ data: Object.values(LandmarkType).map((landmarkType, i) => ({
    villageId, landmarkType, nameAr: 'Synthetic landmark', verificationStatus: statuses[i % statuses.length]!,
  })) });
  await db.facility.createMany({ data: Object.values(FacilityType).map((facilityType, i) => ({
    villageId, facilityType, name: 'Synthetic facility', verificationStatus: statuses[i % statuses.length]!,
  })) });
  for (const parent of [villageId, otherId, deletedId]) {
    await db.landmark.create({ data: { villageId: parent, landmarkType: 'SPRING', nameAr: 'Synthetic extra' } });
    await db.facility.create({ data: { villageId: parent, facilityType: 'SCHOOL', name: 'Synthetic extra' } });
  }
  await db.landmark.create({ data: { villageId, landmarkType: 'SPRING', nameAr: 'Deleted', deletedAt: new Date() } });
  await db.facility.create({ data: { villageId, facilityType: 'SCHOOL', name: 'Deleted', deletedAt: new Date() } });
  auditCount = await db.auditLog.count();
  app = (await import('../../src/app.js')).createApp();
  appDb = (await import('../../src/shared/db.js')).prisma;
}, 30000);
afterAll(async () => {
  if (appDb) await appDb.$disconnect();
  if (app) (await import('../../src/shared/cache.js')).redis.disconnect();
  cache?.disconnect(); if (db) await db.$disconnect();
});
const get = (id: string) => request(app).get(`/api/v1/villages/${id}/statistics`);

it('counts independent children exactly, excluding deleted and other-village records without join multiplication', async () => {
  const response = await get(villageId);
  expect(response.status).toBe(200);
  expect(response.body.data).toEqual({ villageId,
    landmarks: { total: 8, byType: Object.values(LandmarkType).map(type => ({ type, count: type === 'SPRING' ? 2 : 1 })) },
    facilities: { total: 8, byType: Object.values(FacilityType).map(type => ({ type, count: type === 'SCHOOL' ? 2 : 1 })) } });
});
it('includes all verification statuses rather than only VERIFIED', async () => {
  const response = await get(villageId);
  expect(response.body.data.landmarks.total).toBe(8);
  expect(await db.landmark.count({ where: { villageId, deletedAt: null, verificationStatus: 'VERIFIED' } })).toBeLessThan(8);
  expect(response.body.data.facilities.total).toBe(8);
});
it('returns all zero categories for an active empty village', async () => {
  const response = await get(emptyId);
  expect(response.status).toBe(200);
  for (const resource of ['landmarks', 'facilities']) {
    expect(response.body.data[resource].total).toBe(0);
    expect(response.body.data[resource].byType).toHaveLength(7);
    expect(response.body.data[resource].byType.every((x: { count: number }) => x.count === 0)).toBe(true);
  }
});
it('returns 404 for a nonexistent UUID', async () => { expect((await get(randomUUID())).status).toBe(404); });
it('returns 404 for a deleted parent even with active children', async () => { expect((await get(deletedId)).status).toBe(404); });
it('returns validation errors for a slug instead of a UUID', async () => { expect((await get('not-a-uuid')).status).toBe(400); });
it('returns JSON numbers whose totals equal their grouped sums and stable category ordering', async () => {
  const first = await get(villageId); const second = await get(villageId);
  expect(first.body).toEqual(second.body);
  for (const resource of ['landmarks', 'facilities']) {
    const counts = first.body.data[resource];
    expect(typeof counts.total).toBe('number');
    expect(counts.total).toBe(counts.byType.reduce((sum: number, row: { count: number }) => sum + row.count, 0));
  }
});
it('is public, preserves request IDs and creates no audit rows', async () => {
  const response = await get(villageId).set('X-Request-Id', 'statistics-integration');
  expect(response.status).toBe(200); expect(response.headers['x-request-id']).toBe('statistics-integration');
  expect(await db.auditLog.count()).toBe(auditCount);
});

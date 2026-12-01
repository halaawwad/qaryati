import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { validateGrowthTarget } from '../../scripts/growth-integration-safety.mjs';

// Runs the real LAG() query against a disposable PostgreSQL: `node scripts/test-growth-integration.mjs`.
let db: PrismaClient;
let app: Express;
let appDb: PrismaClient;
let cache: Redis;
let villageId: string;
let emptyId: string;
let deletedId: string;
let mainSource: string;
let auditCount: number;

beforeAll(async () => {
  const { token, name } = validateGrowthTarget(process.env);
  db = new PrismaClient({ log: [] });
  expect(await db.$queryRaw`SELECT current_database() AS database, current_user AS username`).toEqual([{ database: name, username: name }]);
  expect(await db.$queryRaw`SELECT shobj_description(oid, 'pg_database') AS token FROM pg_database WHERE datname = current_database()`).toEqual([{ token }]);
  const { Redis } = await import('ioredis');
  cache = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null });
  await cache.connect(); expect(await cache.get('growth-integration-guard')).toBe(token);
  // No fixture writes until disposable database AND Redis ownership are established.
  const governorate = await db.governorate.create({ data: { code: randomUUID(), nameAr: 'Synthetic growth', nameEn: 'Synthetic growth' } });
  const village = async (deleted = false) => (await db.village.create({ data: { slug: randomUUID(), nameAr: 'Synthetic',
    governorateId: governorate.id, ...(deleted ? { deletedAt: new Date() } : {}) } })).id;
  villageId = await village(); emptyId = await village(); deletedId = await village(true);
  const otherId = await village();
  const source = async () => (await db.source.create({ data: { title: 'Synthetic source', sourceType: 'GOVERNMENT' } })).id;
  mainSource = await source();
  const otherSource = await source();
  const record = (data: { villageId: string; referenceYear: number; population: number; sourceId?: string; isPreferred?: boolean; deletedAt?: Date }) =>
    db.populationRecord.create({ data: { sourceId: mainSource, isEstimate: true, isPreferred: true, ...data } });
  await record({ villageId, referenceYear: 2017, population: 20000 });
  await record({ villageId, referenceYear: 2018, population: 20100 });
  // Not preferred: another source's figure for the same year must not count.
  await record({ villageId, referenceYear: 2018, population: 99999, sourceId: otherSource, isPreferred: false });
  // Deleted: 2019 must be skipped, so 2020 compares with 2018.
  await record({ villageId, referenceYear: 2019, population: 50000, deletedAt: new Date() });
  await record({ villageId, referenceYear: 2020, population: 19999 });
  // Other villages' records must not leak into the series.
  await record({ villageId: otherId, referenceYear: 2019, population: 1 });
  await record({ villageId: deletedId, referenceYear: 2017, population: 500 });
  auditCount = await db.auditLog.count();
  app = (await import('../../src/app.js')).createApp();
  appDb = (await import('../../src/shared/db.js')).prisma;
}, 30000);

afterAll(async () => {
  if (appDb) await appDb.$disconnect();
  if (app) (await import('../../src/shared/cache.js')).redis.disconnect();
  cache?.disconnect(); if (db) await db.$disconnect();
});

const get = (id: string) => request(app).get(`/api/v1/villages/${id}/population-growth`);

it('computes year-over-year change with LAG over preferred, non-deleted records only', async () => {
  const response = await get(villageId);
  expect(response.status).toBe(200);
  expect(response.body.data.records).toEqual([
    { referenceYear: 2017, population: 20000, isEstimate: true, sourceId: mainSource, previousYear: null, previousPopulation: null, change: null, percentChange: null },
    { referenceYear: 2018, population: 20100, isEstimate: true, sourceId: mainSource, previousYear: 2017, previousPopulation: 20000, change: 100, percentChange: 0.5 },
    { referenceYear: 2020, population: 19999, isEstimate: true, sourceId: mainSource, previousYear: 2018, previousPopulation: 20100, change: -101, percentChange: -0.5 },
  ]);
});

it('rounds negative growth half away from zero, the same way as PostgreSQL ROUND', async () => {
  // 2017 -> 2020 is -1 / 20000 = -0.005 %: ROUND gives -0.01, while Math.round would give -0.
  const response = await get(villageId);
  expect(response.body.data.summary).toEqual({ fromYear: 2017, toYear: 2020, change: -1, percentChange: -0.01 });
});

it('returns an empty history for an active village without records', async () => {
  const response = await get(emptyId);
  expect(response.status).toBe(200);
  expect(response.body.data).toEqual({ villageId: emptyId, records: [], summary: null });
});

it('returns 404 for a deleted village even when it has records, and for an unknown id', async () => {
  expect((await get(deletedId)).status).toBe(404);
  expect((await get(randomUUID())).status).toBe(404);
});

it('is public, keeps the request ID and writes no audit rows', async () => {
  const response = await get(villageId).set('X-Request-Id', 'growth-integration');
  expect(response.status).toBe(200);
  expect(response.headers['x-request-id']).toBe('growth-integration');
  expect(await db.auditLog.count()).toBe(auditCount);
});

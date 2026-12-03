import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { validateCoverageTarget } from '../../scripts/coverage-integration-safety.mjs';

let db: PrismaClient; let appDb: PrismaClient; let cache: Redis; let app: Express;
let villageId: string; let emptyId: string; let deletedId: string; let partialId: string; let longitudeId: string; let nullYearId: string; let auditCount: number;
beforeAll(async () => {
  const { token, name } = validateCoverageTarget(process.env);
  db = new PrismaClient({ log: [] });
  expect(await db.$queryRaw`SELECT current_database() AS database, current_user AS username`).toEqual([{ database: name, username: name }]);
  expect(await db.$queryRaw`SELECT token FROM coverage_guard.marker`).toEqual([{ token }]);
  expect(await db.$queryRaw`SELECT shobj_description(oid, 'pg_database') AS token FROM pg_database WHERE datname = current_database()`).toEqual([{ token }]);
  const { Redis } = await import('ioredis'); cache = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null }); await cache.connect(); expect(await cache.get('coverage-integration-guard')).toBe(token);
  const governorate = await db.governorate.create({ data: { code: randomUUID(), nameAr: 'Coverage', nameEn: 'Coverage' } });
  async function village(deleted = false) { return (await db.village.create({ data: { slug: randomUUID(), nameAr: 'Village', governorateId: governorate.id, elevationM: 0, areaDunums: 0, latitude: 0, longitude: 0, ...(deleted ? { deletedAt: new Date() } : {}) } })).id; }
  villageId = await village(); emptyId = await village(); deletedId = await village(true);
  partialId = await village();
  nullYearId = await village();
  longitudeId = await village();
  await db.village.update({ where: { id: longitudeId }, data: { latitude: null, longitude: 0 } });
  await db.village.update({ where: { id: partialId }, data: { nameAr: '   ', nameEn: '\t', latitude: 0, longitude: null, elevationM: null, areaDunums: null, locationDescription: ' ', historicalOverview: '\t' } });
  await db.village.update({ where: { id: emptyId }, data: { latitude: null, longitude: null } });
  const active = await db.source.create({ data: { title: 'Active', sourceType: 'OTHER' } });
  const deleted = await db.source.create({ data: { title: 'Deleted', sourceType: 'OTHER', deletedAt: new Date() } });
  await db.populationRecord.createMany({ data: [
    { villageId, population: 10, referenceYear: 1900, sourceId: active.id, isPreferred: true, verificationStatus: 'VERIFIED' },
    { villageId, population: 12, referenceYear: 1900, sourceId: deleted.id, isEstimate: true, needsReview: true, verificationStatus: 'PENDING' },
    { villageId, population: 15, referenceYear: 2000, sourceId: active.id, verificationStatus: 'REJECTED' },
    { villageId, population: 99, referenceYear: 1800, sourceId: active.id, deletedAt: new Date() },
  ] });
  await db.historicalEvent.createMany({ data: [
    { villageId, title: 'one', eventYear: 1800, sourceId: active.id, verificationStatus: 'VERIFIED' },
    { villageId, title: 'two', eventYear: 1900, verificationStatus: 'PENDING' },
    { villageId, title: 'three', eventYear: 2000, sourceId: deleted.id, verificationStatus: 'REJECTED' },
    { villageId, title: 'unknown year', eventYear: null, verificationStatus: 'PENDING' },
    { villageId: nullYearId, title: 'unknown year only', eventYear: null, sourceId: active.id, verificationStatus: 'VERIFIED' },
    { villageId, title: 'deleted', eventYear: 1700, deletedAt: new Date() },
  ] });
  const cases = [
    { verificationStatus: 'PENDING' as const, sourceId: null },
    { verificationStatus: 'VERIFIED' as const, sourceId: active.id },
    { verificationStatus: 'REJECTED' as const, sourceId: deleted.id },
    { verificationStatus: 'PENDING' as const, sourceId: active.id, deletedAt: new Date() },
  ];
  await db.landmark.createMany({ data: cases.map(c => ({ ...c, villageId, nameAr: 'Landmark', landmarkType: 'SPRING' })) });
  await db.heritageItem.createMany({ data: cases.map(c => ({ ...c, villageId, name: 'Heritage', category: 'FOOD' })) });
  await db.economicActivity.createMany({ data: cases.map((c, i) => ({ ...c, villageId, name: 'Economy', category: 'CROP', asOfYear: [1980, 2000, null, 1700][i] })) });
  await db.facility.createMany({ data: cases.map((c, i) => ({ ...c, villageId, name: 'Facility', facilityType: 'SCHOOL', asOfYear: [1990, 2020, null, 1700][i] })) });
  auditCount = await db.auditLog.count(); app = (await import('../../src/app.js')).createApp(); appDb = (await import('../../src/shared/db.js')).prisma;
}, 30000);
afterAll(async () => { if (appDb) await appDb.$disconnect(); if (app) (await import('../../src/shared/cache.js')).redis.disconnect(); cache?.disconnect(); if (db) await db.$disconnect(); });
const get = (id: string) => request(app).get(`/api/v1/villages/${id}/coverage`);
it('aggregates independent active records, all statuses, source states and population years', async () => {
  const response = await get(villageId); expect(response.status).toBe(200); const data = response.body.data;
  expect(data.fields).toMatchObject({ coordinates: 'PRESENT', elevationM: 'PRESENT', areaDunums: 'PRESENT' });
  expect(data.sections.population).toMatchObject({ total: 3, preferred: 1, alternatives: 2, distinctYears: 2, estimates: 1, needsReview: 1, verification: { pending: 1, verified: 1, rejected: 1 }, sources: { active: 2, unassigned: 0, unavailable: 1 }, years: { earliest: 1900, latest: 2000 } });
  expect(data.sections.historicalEvents).toMatchObject({ total: 4, verification: { pending: 2, verified: 1, rejected: 1 }, sources: { active: 1, unassigned: 2, unavailable: 1 }, years: { earliest: 1800, latest: 2000 } });
  for (const key of ['landmarks', 'heritage', 'economy', 'facilities']) {
    expect(data.sections[key]).toMatchObject({ total: 3, verification: { pending: 1, verified: 1, rejected: 1 }, sources: { active: 1, unassigned: 1, unavailable: 1 } });
  }
  expect(data.sections.landmarks.years).toEqual({ applicable: false, earliest: null, latest: null }); expect(data.sections.heritage.years).toEqual({ applicable: false, earliest: null, latest: null });
  expect(data.sections.economy.years).toEqual({ applicable: true, earliest: 1980, latest: 2000 }); expect(data.sections.facilities.years).toEqual({ applicable: true, earliest: 1990, latest: 2020 });
  expect(data.sections.population.years.latest).toBe(2000); // no preferred fallback for that year
  for (const s of Object.values(data.sections) as Array<{total: number; verification: Record<string, number>; sources: Record<string, number>}>) { expect(Object.values(s.verification).reduce((a,b) => a+b, 0)).toBe(s.total); expect(Object.values(s.sources).reduce((a,b) => a+b, 0)).toBe(s.total); }
});
it('returns empty records and missing/deleted/invalid errors without writes', async () => {
  const response = await get(emptyId); expect(response.status).toBe(200); expect(response.body.data.sections.population.total).toBe(0);
  expect(response.body.data.fields.coordinates).toBe('MISSING');
  expect((await get(deletedId)).status).toBe(404); expect((await get(randomUUID())).status).toBe(404); expect((await get('invalid')).status).toBe(400);
  expect(await db.auditLog.count()).toBe(auditCount); expect(await db.populationRecord.count({ where: { villageId } })).toBe(4);
});
it('classifies partial coordinates and blank text without treating numeric zero as missing', async () => {
  const partial = await get(partialId); expect(partial.status).toBe(200);
  expect(partial.body.data.fields).toMatchObject({ nameAr: 'MISSING', nameEn: 'MISSING', coordinates: 'PARTIAL', elevationM: 'MISSING', areaDunums: 'MISSING', locationDescription: 'MISSING', historicalOverview: 'MISSING' });
  expect(partial.body.data.flags[0].code).toBe('COORDINATES_PARTIAL');
  expect((await get(longitudeId)).body.data.fields.coordinates).toBe('PARTIAL');
  const complete = await get(villageId); expect(complete.body.data.fields).toMatchObject({ coordinates: 'PRESENT', elevationM: 'PRESENT', areaDunums: 'PRESENT' });
});
it('does not mutate village, content, sources, or audit rows across repeated reads', async () => {
  async function snapshot() {
    return Promise.all([
      db.village.findMany({ orderBy: { id: 'asc' } }), db.populationRecord.findMany({ orderBy: { id: 'asc' } }),
      db.historicalEvent.findMany({ orderBy: { id: 'asc' } }), db.landmark.findMany({ orderBy: { id: 'asc' } }),
      db.heritageItem.findMany({ orderBy: { id: 'asc' } }), db.economicActivity.findMany({ orderBy: { id: 'asc' } }),
      db.facility.findMany({ orderBy: { id: 'asc' } }), db.source.findMany({ orderBy: { id: 'asc' } }), db.auditLog.findMany({ orderBy: { id: 'asc' } }),
    ]);
  }
  const before = await snapshot(); for (let i = 0; i < 3; i++) expect((await get(villageId)).status).toBe(200); expect(await snapshot()).toEqual(before);
});
it('matches the totals and verification states in each public list', async () => {
  const data = (await get(villageId)).body.data;
  const paths = { population: 'population-records?includeAll=true', historicalEvents: 'events', landmarks: 'landmarks', heritage: 'heritage', economy: 'economy', facilities: 'facilities' };
  for (const [section, path] of Object.entries(paths)) {
    const response = await request(app).get(`/api/v1/villages/${villageId}/${path}`);
    expect(response.status, section).toBe(200); expect(response.body.meta.total, section).toBe(data.sections[section].total);
    const statuses = response.body.data.map((record: { verificationStatus: string }) => record.verificationStatus).sort();
    expect(statuses, section).toEqual(section === 'historicalEvents' ? ['PENDING', 'PENDING', 'REJECTED', 'VERIFIED'] : ['PENDING', 'REJECTED', 'VERIFIED']);
  }
});
it('counts events with no year without changing the recorded-year range', async () => {
  const mixed = (await get(villageId)).body.data.sections.historicalEvents;
  expect(mixed).toMatchObject({ total: 4, verification: { pending: 2, verified: 1, rejected: 1 }, sources: { active: 1, unassigned: 2, unavailable: 1 }, years: { applicable: true, earliest: 1800, latest: 2000 } });
  const onlyNull = (await get(nullYearId)).body.data.sections.historicalEvents;
  expect(onlyNull).toMatchObject({ total: 1, verification: { pending: 0, verified: 1, rejected: 0 }, sources: { active: 1, unassigned: 0, unavailable: 0 }, years: { applicable: true, earliest: null, latest: null } });
});
it('explains the exact parameterized repository statement on disposable fixtures', async () => {
  const parent = await db.village.findUniqueOrThrow({ where: { id: villageId }, select: { governorateId: true } });
  const source = await db.source.create({ data: { title: 'Synthetic plan fixture', sourceType: 'OTHER' } });
  const villages = await Promise.all(Array.from({ length: 3 }, () => db.village.create({ data: { slug: randomUUID(), nameAr: 'Synthetic plan village', governorateId: parent.governorateId } })));
  const records = villages.flatMap(v => Array.from({ length: 50 }, (_, i) => ({ villageId: v.id, i })));
  await db.populationRecord.createMany({ data: records.map(({ villageId: id, i }) => ({ villageId: id, population: i + 1, referenceYear: 1900 + i, sourceId: source.id })) });
  await db.historicalEvent.createMany({ data: records.map(({ villageId: id, i }) => ({ villageId: id, title: 'Synthetic event', eventYear: 1900 + i })) });
  await db.landmark.createMany({ data: records.map(({ villageId: id }) => ({ villageId: id, nameAr: 'Synthetic landmark', landmarkType: 'SPRING' })) });
  await db.heritageItem.createMany({ data: records.map(({ villageId: id }) => ({ villageId: id, name: 'Synthetic heritage', category: 'FOOD' })) });
  await db.economicActivity.createMany({ data: records.map(({ villageId: id, i }) => ({ villageId: id, name: 'Synthetic economy', category: 'CROP', asOfYear: 1900 + i })) });
  await db.facility.createMany({ data: records.map(({ villageId: id, i }) => ({ villageId: id, name: 'Synthetic facility', facilityType: 'SCHOOL', asOfYear: 1900 + i })) });
  const targetId = villages[0]!.id;
  await db.historicalEvent.create({ data: { villageId: targetId, title: 'Target-only event', eventYear: 1800 } });
  const coverage = await get(targetId); expect(coverage.status).toBe(200);
  for (const [name, section] of Object.entries(coverage.body.data.sections) as Array<[string, {total: number}]>) expect(section.total).toBe(name === 'historicalEvents' ? 51 : 50);
  expect(coverage.body.data.sections.population.distinctYears).toBe(50);
  expect((await get(villages[1]!.id)).body.data.sections.historicalEvents.total).toBe(50);
  const { coverageQuery } = await import('../../src/modules/villages/village-coverage.repository.js');
  const result = await db.$queryRaw<Array<{ 'QUERY PLAN': unknown }>>(Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${coverageQuery(targetId)}`);
  expect(result).toHaveLength(1); console.log('COVERAGE_PLAN_FIXTURE', JSON.stringify({ villages: 3, recordsPerVillagePerSection: 50, targetExtraEvents: 1, totalContentRecords: 901 })); console.log('COVERAGE_PLAN', JSON.stringify(result[0]!['QUERY PLAN']));
}, 30000);
it('validates actual HTTP responses against documented OpenAPI schemas and detects contract defects', async () => {
  const requireTools = createRequire(import.meta.url);
  const yaml = requireTools('js-yaml'); const Ajv = requireTools('ajv');
  const spec = yaml.load(readFileSync('docs/openapi/coverage.yaml', 'utf8'));
  const ajv = new Ajv({ strict: false, allErrors: true });
  ajv.addFormat('uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  ajv.addFormat('date-time', (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)));
  const responses = spec.paths['/villages/{id}/coverage'].get.responses;
  const validators = Object.fromEntries(['200', '400', '404', '500'].map(status => [status, ajv.compile({ ...responses[status].content['application/json'].schema, components: spec.components })]));
  const populated = await get(villageId); const empty = await get(emptyId); const partial = await get(partialId);
  const invalid = await get('invalid'); const missing = await get(randomUUID()); const deleted = await get(deletedId);
  const mocked = vi.spyOn(appDb, '$queryRaw').mockRejectedValueOnce(new Error('private database failure'));
  const failure = await get(villageId); mocked.mockRestore();
  for (const response of [populated, empty, partial, invalid, missing, deleted, failure]) {
    const validate = validators[String(response.status)]; expect(validate, `Unexpected status ${response.status}`).toBeDefined();
    expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
  }
  expect(invalid.status).toBe(400); expect(missing.status).toBe(404); expect(deleted.status).toBe(404); expect(failure.status).toBe(500);
  const broken = structuredClone(populated.body); broken.data.sections.population.total = -1;
  expect(validators['200'](broken)).toBe(false);
  const brokenEnum = structuredClone(populated.body); brokenEnum.data.fields.coordinates = 'UNKNOWN'; expect(validators['200'](brokenEnum)).toBe(false);
  const brokenEnvelope = structuredClone(failure.body); delete brokenEnvelope.error.requestId; expect(validators['500'](brokenEnvelope)).toBe(false);
  console.log('COVERAGE_OBSERVED_POPULATED', JSON.stringify(populated.body));
  console.log('COVERAGE_OBSERVED_EMPTY', JSON.stringify(empty.body));
  console.log('COVERAGE_OBSERVED_ERROR', JSON.stringify(invalid.body));
});

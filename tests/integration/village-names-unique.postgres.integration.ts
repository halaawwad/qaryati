import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { validateNamesTarget } from '../../scripts/names-integration-safety.mjs';

// Runs against a disposable PostgreSQL with all migrations: `node scripts/test-names-integration.mjs`.
let db: PrismaClient;
let app: Express;
let appDb: PrismaClient;
let cache: Redis;
let villageId: string;
let token: string;

beforeAll(async () => {
  const target = validateNamesTarget(process.env);
  db = new PrismaClient({ log: [] });
  expect(await db.$queryRaw`SELECT current_database() AS database, current_user AS username`).toEqual([{ database: target.name, username: target.name }]);
  expect(await db.$queryRaw`SELECT shobj_description(oid, 'pg_database') AS token FROM pg_database WHERE datname = current_database()`).toEqual([{ token: target.token }]);
  const { Redis } = await import('ioredis');
  cache = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null });
  await cache.connect(); expect(await cache.get('names-integration-guard')).toBe(target.token);
  // No fixture writes until disposable database AND Redis ownership are established.
  const governorate = await db.governorate.create({ data: { code: randomUUID(), nameAr: 'Synthetic names', nameEn: 'Synthetic names' } });
  villageId = (await db.village.create({ data: { slug: randomUUID(), nameAr: 'Synthetic', governorateId: governorate.id } })).id;
  const editor = randomUUID();
  await db.user.create({ data: { id: editor, email: `${editor}@integration.invalid`, fullName: 'Editor', passwordHash: 'unused', role: 'EDITOR' } });
  token = jwt.sign({ role: 'EDITOR' }, process.env.JWT_ACCESS_SECRET!, { subject: editor, algorithm: 'HS256' });
  app = (await import('../../src/app.js')).createApp();
  appDb = (await import('../../src/shared/db.js')).prisma;
}, 30000);

afterAll(async () => {
  if (appDb) await appDb.$disconnect();
  if (app) (await import('../../src/shared/cache.js')).redis.disconnect();
  cache?.disconnect(); if (db) await db.$disconnect();
});

const addName = (name: string, language = 'en') => request(app)
  .post(`/api/v1/villages/${villageId}/names`)
  .set('Authorization', `Bearer ${token}`)
  .send({ name, language, nameType: 'ALT_SPELLING' });
const activeCount = (name: string) => db.villageName.count({
  where: { villageId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
});

it('stores the name once when identical requests arrive at the same moment', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => addName('Race Name')));
  const statuses = responses.map(r => r.status).sort();
  expect(statuses.filter(s => s === 201)).toHaveLength(1);
  expect(statuses.filter(s => s !== 201).every(s => s === 409)).toBe(true);
  for (const r of responses.filter(r => r.status === 409)) expect(r.body.error.code).toBe('VILLAGE_NAME_EXISTS');
  expect(await activeCount('Race Name')).toBe(1);
});

it('treats names that differ only in letter case as the same name', async () => {
  expect((await addName('Case Name')).status).toBe(201);
  const duplicate = await addName('CASE name');
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.error.code).toBe('VILLAGE_NAME_EXISTS');
});

it('allows the same text in another language', async () => {
  expect((await addName('Shared', 'en')).status).toBe(201);
  expect((await addName('Shared', 'ar')).status).toBe(201);
});

it('allows a soft-deleted name to be added again', async () => {
  const first = await addName('Deleted Name');
  expect(first.status).toBe(201);
  await db.villageName.update({ where: { id: first.body.data.id }, data: { deletedAt: new Date() } });
  expect((await addName('Deleted Name')).status).toBe(201);
});

it('the database itself rejects a duplicate that skips the service check', async () => {
  await expect(db.villageName.create({ data: { villageId, name: 'race name', language: 'en', nameType: 'ALT_SPELLING' } }))
    .rejects.toMatchObject({ code: 'P2002' });
});

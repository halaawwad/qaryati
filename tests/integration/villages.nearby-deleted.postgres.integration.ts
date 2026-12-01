// Nearby places against a real PostgreSQL: a soft-deleted village is not returned, in either direction of a
// relation and in radius mode, while the relation rows themselves stay in the database.
//
// Same rules as villages.search.postgres.integration.ts: opt-in, and only the isolated local database
//   QARYATI_POSTGRES_INTEGRATION=1 DATABASE_URL=postgresql://qaryati_local:<password>@127.0.0.1:55433/qaryati_local?schema=public
//   npm run test:integration
// The database needs the migrations applied (npx prisma migrate deploy).
//
// It creates its own governorate and villages and removes exactly those rows by id.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { VillageService } from '../../src/modules/villages/villages.service.js';

let db: PrismaClient;
let service: VillageService;
let verified = false;
const runId = randomUUID().slice(0, 8);
const governorateId = randomUUID();
const villageIds: string[] = [];

function validateTarget(): void {
  if (process.env.QARYATI_POSTGRES_INTEGRATION !== '1') throw new Error('PostgreSQL integration opt-in required');
  try {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' ||
        url.port !== '55433' || url.pathname !== '/qaryati_local' || url.hash ||
        [...url.searchParams.keys()].some(key => key !== 'schema') ||
        (url.searchParams.has('schema') && url.searchParams.get('schema') !== 'public')) throw new Error();
  } catch {
    throw new Error('Integration database target is not allowed');
  }
}

// Re-throw without the original stack or Prisma metadata, which can contain connection details.
function safeFailure(error: unknown): never {
  const code = typeof error === 'object' && error !== null && 'code' in error &&
    typeof error.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code) ? error.code : 'UNKNOWN';
  throw new Error(`Integration operation failed (code: ${code}); inspect the failing test name`);
}

function safeTest(fn: () => Promise<void>): () => Promise<void> {
  return async () => { try { await fn(); } catch (error) {
    if (error instanceof Error && error.name === 'AssertionError') throw error;
    safeFailure(error);
  } };
}

/** Villages a few hundred metres apart, so every radius query in this file finds them. */
async function newVillage(key: string, offset: number): Promise<string> {
  const id = randomUUID();
  villageIds.push(id);
  await db.village.create({
    data: {
      id,
      slug: `integration-nearby-${runId}-${key}`,
      nameAr: `قرية ${key} ${runId}`,
      governorateId,
      latitude: 32.0 + offset / 1000,
      longitude: 35.0 + offset / 1000,
    },
  });
  return id;
}

const relate = (villageId: string, relatedVillageId: string | null, placeName: string) =>
  db.nearbyPlace.create({
    data: { villageId, relatedVillageId, placeName, placeType: relatedVillageId ? 'VILLAGE' : 'CITY', relation: 'NEARBY', distanceKm: 1 },
  });
const softDelete = (id: string) => db.village.update({ where: { id }, data: { deletedAt: new Date() } });
const names = async (id: string) => ((await service.listNearby(id, {})) as Array<{ placeName: string }>).map(p => p.placeName).sort();
const radiusIds = async (id: string) => ((await service.listNearby(id, { radiusKm: 50 })) as Array<{ id: string }>).map(v => v.id).sort();

beforeAll(async () => {
  validateTarget();
  try {
    const { PrismaClient } = await import('@prisma/client');
    db = new PrismaClient({ log: [] });
    vi.doMock('../../src/shared/db.js', () => ({ prisma: db }));
    const identity = await db.$queryRaw<Array<{ database: string; username: string }>>`SELECT current_database() AS database, current_user AS username`;
    if (identity.length !== 1 || identity[0]?.database !== 'qaryati_local' || identity[0]?.username !== 'qaryati_local') {
      throw new Error('Integration database identity is not allowed');
    }
    verified = true;
    const { VillageService } = await import('../../src/modules/villages/villages.service.js');
    service = new VillageService();
    await db.governorate.create({ data: { id: governorateId, nameAr: `محافظة ${runId}`, nameEn: `Integration ${runId}`, code: `D${runId}` } });
  } catch (error) {
    if (verified) { try { await removeFixtures(); } catch { /* Report only the safe error below. */ } }
    if (db) { try { await db.$disconnect(); } catch { /* Report only the safe error below. */ } }
    safeFailure(error);
  }
});

// Exact ids only; do not remove rows belonging to anything else.
async function removeFixtures(): Promise<void> {
  await db.nearbyPlace.deleteMany({ where: { OR: [{ villageId: { in: villageIds } }, { relatedVillageId: { in: villageIds } }] } });
  await db.village.deleteMany({ where: { id: { in: villageIds } } });
  await db.governorate.deleteMany({ where: { id: governorateId } });
}

afterAll(async () => {
  try {
    if (verified) {
      await removeFixtures();
      const left =
        (await db.village.count({ where: { id: { in: villageIds } } })) +
        (await db.nearbyPlace.count({ where: { villageId: { in: villageIds } } })) +
        (await db.governorate.count({ where: { id: governorateId } }));
      if (left !== 0) throw new Error('Fixtures were not removed');
    }
    if (db) await db.$disconnect();
  } catch (error) { safeFailure(error); }
});

describe('Nearby places and a soft-deleted village, with PostgreSQL', () => {
  it('a relation recorded on the village is not returned once the related village is deleted, but the row stays', safeTest(async () => {
    const a = await newVillage('forward-a', 0);
    const b = await newVillage('forward-b', 1);
    await relate(a, b, `Forward B ${runId}`);
    await relate(a, null, `Nablus ${runId}`);

    expect(await names(a)).toEqual([`Forward B ${runId}`, `Nablus ${runId}`]);

    await softDelete(b);

    // The place that is not a village stays; the deleted village is gone from the answer, name included.
    expect(await names(a)).toEqual([`Nablus ${runId}`]);
    expect(await db.nearbyPlace.count({ where: { villageId: a, relatedVillageId: b } })).toBe(1);
  }));

  it('a relation recorded on the other village is not returned once that village is deleted, but the row stays', safeTest(async () => {
    const a = await newVillage('reverse-a', 2);
    const c = await newVillage('reverse-c', 3);
    await relate(c, a, `Reverse A ${runId}`);

    // Seen from A, the place is C (the village that recorded the relation).
    expect(await names(a)).toEqual([`قرية reverse-c ${runId}`]);

    await softDelete(c);

    expect(await names(a)).toEqual([]);
    expect(await db.nearbyPlace.count({ where: { villageId: c, relatedVillageId: a } })).toBe(1);
  }));

  it('radius mode does not return a deleted village', safeTest(async () => {
    const a = await newVillage('radius-a', 4);
    const b = await newVillage('radius-b', 5);
    const c = await newVillage('radius-c', 6);

    expect(await radiusIds(a)).toEqual(expect.arrayContaining([b, c]));

    await softDelete(b);

    const after = await radiusIds(a);
    expect(after).toContain(c);
    expect(after).not.toContain(b);
  }));

  it('a deleted village itself answers 404 for both modes', safeTest(async () => {
    const d = await newVillage('self-deleted', 7);
    await softDelete(d);

    await expect(service.listNearby(d, {})).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.listNearby(d, { radiusKm: 5 })).rejects.toMatchObject({ statusCode: 404 });
  }));
});

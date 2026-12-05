// Editor ownership against a real PostgreSQL: createdByMe filtering before pagination and counts,
// isOwn lookup, optional authentication for inactive accounts, and the editor edit rules.
//
// Same rules as villages.names-review.postgres.integration.ts: opt-in, and only the isolated local database
//   QARYATI_POSTGRES_INTEGRATION=1 DATABASE_URL=postgresql://qaryati_local:<password>@127.0.0.1:55433/qaryati_local?schema=public
//   npm run test:integration
// It creates its own governorate, users, villages, sources and records, and removes exactly those rows by id.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Role, type PrismaClient } from '@prisma/client';

let db: PrismaClient;
let verified = false;
const runId = randomUUID().slice(0, 8);
const governorateId = randomUUID();
const owner = randomUUID(), other = randomUUID(), inactive = randomUUID();
const villageIds: string[] = [], sourceIds: string[] = [], landmarkIds: string[] = [], populationIds: string[] = [], nameIds: string[] = [];
const requestId = `ownership-${runId}`;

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

async function removeFixtures(): Promise<void> {
  const entityIds = [...villageIds, ...sourceIds, ...landmarkIds, ...populationIds, ...nameIds];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entityIds } }, { requestId }] } });
  await db.landmark.deleteMany({ where: { id: { in: landmarkIds } } });
  await db.populationRecord.deleteMany({ where: { id: { in: populationIds } } });
  await db.villageName.deleteMany({ where: { id: { in: nameIds } } });
  await db.village.deleteMany({ where: { id: { in: villageIds } } });
  await db.source.deleteMany({ where: { id: { in: sourceIds } } });
  await db.user.deleteMany({ where: { id: { in: [owner, other, inactive] } } });
  await db.governorate.deleteMany({ where: { id: governorateId } });
}

let villageA: string;
let ownSource: string;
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

    await db.governorate.create({ data: { id: governorateId, nameAr: `محافظة ${runId}`, nameEn: `Ownership ${runId}`, code: `O${runId}` } });
    for (const [id, isActive] of [[owner, true], [other, true], [inactive, false]] as const) {
      await db.user.create({ data: { id, email: `${id}@ownership.invalid`, fullName: 'Synthetic', passwordHash: 'unused', role: Role.EDITOR, isActive } });
    }
    // Villages: 3 by owner, 2 by other.
    for (let i = 0; i < 5; i++) {
      const id = randomUUID(); villageIds.push(id);
      await db.village.create({ data: { id, slug: `integration-own-${runId}-${i}`, nameAr: `قرية ملكية ${runId} ${i}`, governorateId, createdById: i < 3 ? owner : other } });
    }
    villageA = villageIds[0]!;
    for (const by of [owner, other]) {
      const id = randomUUID(); sourceIds.push(id);
      await db.source.create({ data: { id, title: `Source ${runId}`, sourceType: 'BOOK', createdById: by } });
    }
    ownSource = sourceIds[0]!;
    // Landmarks in village A: 3 by owner (one verified), 2 by other.
    for (let i = 0; i < 5; i++) {
      const id = randomUUID(); landmarkIds.push(id);
      await db.landmark.create({ data: { id, villageId: villageA, nameAr: `معلم ${i}`, landmarkType: 'OTHER', createdById: i < 3 ? owner : other, verificationStatus: i === 2 ? 'VERIFIED' : 'PENDING' } });
    }
    // Population in village A: owner has a preferred and a non-preferred value; other has one.
    for (const [year, by, isPreferred] of [[2001, owner, true], [2002, owner, false], [2003, other, true]] as const) {
      const id = randomUUID(); populationIds.push(id);
      await db.populationRecord.create({ data: { id, villageId: villageA, population: 100 + year, referenceYear: year, sourceId: ownSource, isPreferred, createdById: by } });
    }
    for (const by of [owner, other]) {
      const id = randomUUID(); nameIds.push(id);
      await db.villageName.create({ data: { id, villageId: villageA, name: `Name ${runId} ${by.slice(0, 4)}`, language: 'en', nameType: 'ALT_SPELLING', createdById: by } });
    }
  } catch (error) {
    if (verified) { try { await removeFixtures(); } catch { /* Report only the safe error below. */ } }
    if (db) { try { await db.$disconnect(); } catch { /* Report only the safe error below. */ } }
    safeFailure(error);
  }
});

afterAll(async () => {
  try {
    if (verified) {
      await removeFixtures();
      const left = (await db.village.count({ where: { id: { in: villageIds } } })) + (await db.user.count({ where: { id: { in: [owner, other, inactive] } } })) +
        (await db.landmark.count({ where: { id: { in: landmarkIds } } })) + (await db.source.count({ where: { id: { in: sourceIds } } }));
      if (left !== 0) throw new Error('Fixtures were not removed');
    }
    if (db) await db.$disconnect();
  } catch (error) { safeFailure(error); }
});

describe('Editor ownership, with PostgreSQL', () => {
  it('createdByMe filters before pagination and totals (landmarks, villages search and filter, sources)', safeTest(async () => {
    const { landmarkService } = await import('../../src/modules/landmarks/landmarks.service.js');
    const page2 = await landmarkService.list(villageA, { page: 2, limit: 1 }, owner);
    expect(page2.meta).toMatchObject({ page: 2, total: 3, totalPages: 3, hasNextPage: true, hasPrevPage: true });
    const all = await landmarkService.list(villageA, { limit: 100 }, owner);
    expect(all.items.map(i => i.id).sort()).toEqual(landmarkIds.slice(0, 3).sort());
    expect((await landmarkService.list(villageA, { limit: 100, verificationStatus: 'VERIFIED' }, owner)).meta.total).toBe(1);
    expect((await landmarkService.list(villageA, { limit: 100 })).meta.total).toBe(5);
    expect(all.items.every(i => !('createdById' in i))).toBe(true);

    const { villageService } = await import('../../src/modules/villages/villages.service.js');
    const searched = await villageService.list({ search: `ملكية ${runId}`, limit: 2 }, other);
    expect(searched.meta).toMatchObject({ total: 2, totalPages: 1 });
    expect((await villageService.list({ governorateId, limit: 100 }, owner)).meta.total).toBe(3);
    expect((await villageService.list({ governorateId, limit: 100 })).meta.total).toBe(5);

    const { sourceService } = await import('../../src/modules/sources/sources.service.js');
    const own = await sourceService.list({ limit: 100 }, owner);
    expect(own.items.map(s => s.id)).toEqual([ownSource]);
  }));

  it('population keeps preferred/includeAll semantics under createdByMe', safeTest(async () => {
    const { populationService } = await import('../../src/modules/population/population.service.js');
    const preferred = await populationService.list(villageA, {}, owner);
    expect(preferred.items.map(r => r.referenceYear)).toEqual([2001]);
    const everything = await populationService.list(villageA, { includeAll: true }, owner);
    expect(everything.meta.total).toBe(2);
    expect((await populationService.list(villageA, { includeAll: true })).meta.total).toBe(3);
  }));

  it('readOwnedIds returns only the viewer\'s ids, per entity', safeTest(async () => {
    const { readOwnedIds } = await import('../../src/shared/ownership.js');
    expect([...await readOwnedIds('landmark', landmarkIds, owner)].sort()).toEqual(landmarkIds.slice(0, 3).sort());
    expect([...await readOwnedIds('villageName', nameIds, other)]).toEqual([nameIds[1]]);
    expect([...await readOwnedIds('populationRecord', populationIds, other)]).toEqual([populationIds[2]]);
    expect((await readOwnedIds('village', villageIds, inactive)).size).toBe(0);
  }));

  it('optional authentication personalises only active accounts', safeTest(async () => {
    const { createAuthenticateOptional } = await import('../../src/shared/middlewares/authenticateOptional.js');
    const run = async (id: string) => {
      const mw = createAuthenticateOptional({ verify: () => ({ id, role: Role.EDITOR }), findUser: (uid) => db.user.findUnique({ where: { id: uid }, select: { id: true, role: true, isActive: true } }) });
      const req = { get: () => 'Bearer synthetic' } as unknown as Parameters<typeof mw>[0] & { viewer?: { id: string } };
      const res = { vary() {}, set() {} } as unknown as Parameters<typeof mw>[1];
      await new Promise<void>((resolve, reject) => mw(req, res, (err?: unknown) => err ? reject(err) : resolve()));
      return req.viewer;
    };
    expect(await run(owner)).toEqual({ id: owner, role: Role.EDITOR });
    expect(await run(inactive)).toBeUndefined();
    expect(await run(randomUUID())).toBeUndefined();
  }));

  it('backend rules: editor edits own pending landmark only; verified or another editor\'s record is refused', safeTest(async () => {
    const { landmarkService } = await import('../../src/modules/landmarks/landmarks.service.js');
    const ctx = (actorId: string) => ({ actorId, role: Role.EDITOR, requestId });
    const updated = await landmarkService.update(landmarkIds[0]!, { version: 1, nameAr: 'معدّل' }, ctx(owner));
    expect(updated).toMatchObject({ nameAr: 'معدّل', version: 2 });
    await expect(landmarkService.update(landmarkIds[3]!, { version: 1, nameAr: 'x' }, ctx(owner))).rejects.toMatchObject({ statusCode: 403, code: 'LANDMARK_EDIT_FORBIDDEN' });
    await expect(landmarkService.update(landmarkIds[2]!, { version: 1, nameAr: 'x' }, ctx(owner))).rejects.toMatchObject({ statusCode: 403, code: 'CHANGE_REQUEST_REQUIRED' });
    expect(await db.landmark.findUniqueOrThrow({ where: { id: landmarkIds[3]! } })).toMatchObject({ nameAr: 'معلم 3', version: 1 });
  }));
});

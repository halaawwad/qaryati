// Alternate names against a real PostgreSQL: the partial unique index on village_names closes the race that the
// check in code cannot (two requests adding the same name at the same moment).
//
// Same rules as villages.search.postgres.integration.ts: opt-in, and only the isolated local database
//   QARYATI_POSTGRES_INTEGRATION=1 DATABASE_URL=postgresql://qaryati_local:<password>@127.0.0.1:55433/qaryati_local?schema=public
//   npm run test:integration
// The database needs the migrations applied (npx prisma migrate deploy), including
// 20261201120000_village_names_unique_active.
//
// It creates its own governorate, user and villages, and removes exactly those rows by id (and their audit rows).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Role, type PrismaClient } from '@prisma/client';
import type { VillageRelationsService } from '../../src/modules/villages/village-relations.service.js';
import type { WriteActor } from '../../src/modules/villages/villages.service.js';

let db: PrismaClient;
let service: VillageRelationsService;
let actor: WriteActor;
let verified = false;
const runId = randomUUID().slice(0, 8);
const governorateId = randomUUID();
const userId = randomUUID();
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

async function newVillage(key: string): Promise<string> {
  const id = randomUUID();
  villageIds.push(id);
  await db.village.create({ data: { id, slug: `integration-names-${runId}-${key}`, nameAr: `قرية ${key} ${runId}`, governorateId } });
  return id;
}

const nameInput = (name: string, language = 'en') => ({ name, language, nameType: 'ALT_SPELLING' as const });
const activeNames = (villageId: string) => db.villageName.findMany({ where: { villageId, deletedAt: null } });
const auditRows = (entityIds: string[]) => db.auditLog.findMany({ where: { entityType: 'village_name', entityId: { in: entityIds } } });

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

    const { VillageRelationsService } = await import('../../src/modules/villages/village-relations.service.js');
    service = new VillageRelationsService();

    await db.governorate.create({ data: { id: governorateId, nameAr: `محافظة ${runId}`, nameEn: `Integration ${runId}`, code: `N${runId}` } });
    await db.user.create({ data: { id: userId, email: `${userId}@names-unique.invalid`, fullName: 'Synthetic actor', passwordHash: 'unused', role: Role.EDITOR } });
    actor = { userId, role: Role.EDITOR, requestId: `names-unique-${runId}` };
  } catch (error) {
    if (verified) { try { await removeFixtures(); } catch { /* Report only the safe error below. */ } }
    if (db) { try { await db.$disconnect(); } catch { /* Report only the safe error below. */ } }
    safeFailure(error);
  }
});

// Exact ids only; do not remove rows belonging to anything else.
async function removeFixtures(): Promise<void> {
  const names = await db.villageName.findMany({ where: { villageId: { in: villageIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: 'village_name', entityId: { in: names.map(n => n.id) } } });
  await db.villageName.deleteMany({ where: { villageId: { in: villageIds } } });
  await db.village.deleteMany({ where: { id: { in: villageIds } } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.governorate.deleteMany({ where: { id: governorateId } });
}

afterAll(async () => {
  try {
    if (verified) {
      await removeFixtures();
      const left =
        (await db.village.count({ where: { id: { in: villageIds } } })) +
        (await db.villageName.count({ where: { villageId: { in: villageIds } } })) +
        (await db.user.count({ where: { id: userId } })) +
        (await db.governorate.count({ where: { id: governorateId } }));
      if (left !== 0) throw new Error('Fixtures were not removed');
    }
    if (db) await db.$disconnect();
  } catch (error) { safeFailure(error); }
});

describe('Alternate names: duplicates are stopped by the database, with PostgreSQL', () => {
  it('two simultaneous requests with the same name: exactly one is created, the other gets 409, one audit row', safeTest(async () => {
    const villageId = await newVillage('race');

    // Case variants of one name, sent at the same moment; any of them may win.
    const variants = ['Bayta', 'BAYTA', 'bayta', 'Bayta'];
    const results = await Promise.allSettled(variants.map(name => service.addName(villageId, nameInput(name), actor)));

    const created = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof service.addName>>> => r.status === 'fulfilled');
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(variants.length - 1);
    for (const r of refused) expect(r.reason).toMatchObject({ statusCode: 409, code: 'VILLAGE_NAME_EXISTS' });

    expect(await activeNames(villageId)).toHaveLength(1);
    const audits = await auditRows((await db.villageName.findMany({ where: { villageId }, select: { id: true } })).map(n => n.id));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'CREATE', entityId: created[0]?.value.id });
  }));

  it('a simultaneous update into an existing name is refused with the same 409', safeTest(async () => {
    const villageId = await newVillage('update-race');
    const taken = await service.addName(villageId, nameInput('Taken'), actor);
    const a = await service.addName(villageId, nameInput('First'), actor);
    const b = await service.addName(villageId, nameInput('Second'), actor);

    const results = await Promise.allSettled([
      service.updateName(villageId, a.id, { version: 1, name: 'Shared' }, actor),
      service.updateName(villageId, b.id, { version: 1, name: 'SHARED' }, actor),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(refused?.reason).toMatchObject({ statusCode: 409, code: 'VILLAGE_NAME_EXISTS' });

    // An update into a name that is already there is the ordinary 409.
    await expect(service.updateName(villageId, taken.id, { version: 1, name: 'shared' }, actor))
      .rejects.toMatchObject({ statusCode: 409, code: 'VILLAGE_NAME_EXISTS' });

    // 3 creates + 1 successful update = 4 audit rows; the refused requests wrote none.
    const ids = (await db.villageName.findMany({ where: { villageId }, select: { id: true } })).map(n => n.id);
    expect(await auditRows(ids)).toHaveLength(4);
  }));

  it('the index itself refuses a duplicate that bypasses the service, and ignores deleted rows, other languages and other villages', safeTest(async () => {
    const villageId = await newVillage('index');
    const otherVillageId = await newVillage('index-other');
    const base = { villageId, nameType: 'ALT_SPELLING' as const };
    const first = await db.villageName.create({ data: { ...base, name: 'Ain Sara', language: 'en' } });

    await expect(db.villageName.create({ data: { ...base, name: 'AIN SARA', language: 'en' } })).rejects.toMatchObject({ code: 'P2002' });

    await db.villageName.create({ data: { ...base, name: 'Ain Sara', language: 'ar' } });
    await db.villageName.create({ data: { ...base, villageId: otherVillageId, name: 'Ain Sara', language: 'en' } });

    await db.villageName.update({ where: { id: first.id }, data: { deletedAt: new Date() } });
    await expect(db.villageName.create({ data: { ...base, name: 'Ain Sara', language: 'en' } })).resolves.toMatchObject({ name: 'Ain Sara' });
  }));
});

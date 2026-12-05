// Verifying and rejecting an alternate name against a real PostgreSQL: the status, the version, the audit row in the
// same transaction, and what happens when two reviewers decide at the same moment.
//
// Same rules as villages.search.postgres.integration.ts: opt-in, and only the isolated local database
//   QARYATI_POSTGRES_INTEGRATION=1 DATABASE_URL=postgresql://qaryati_local:<password>@127.0.0.1:55433/qaryati_local?schema=public
//   npm run test:integration
// The database needs the migrations applied (npx prisma migrate deploy).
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
  await db.village.create({ data: { id, slug: `integration-review-${runId}-${key}`, nameAr: `قرية ${key} ${runId}`, governorateId } });
  return id;
}

const nameInput = (name: string) => ({ name, language: 'en', nameType: 'ALT_SPELLING' as const });
const row = (id: string) => db.villageName.findUniqueOrThrow({ where: { id } });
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

    await db.governorate.create({ data: { id: governorateId, nameAr: `محافظة ${runId}`, nameEn: `Integration ${runId}`, code: `R${runId}` } });
    await db.user.create({ data: { id: userId, email: `${userId}@names-review.invalid`, fullName: 'Synthetic actor', passwordHash: 'unused', role: Role.EDITOR } });
    actor = { userId, role: Role.EDITOR, requestId: `names-review-${runId}` };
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

describe('Alternate name review, with PostgreSQL', () => {
  it('verify and reject set the status, bump the version and write one audit row each', safeTest(async () => {
    const villageId = await newVillage('decide');
    const created = await service.addName(villageId, nameInput('Decide'), actor);

    const verified = await service.verifyName(villageId, created.id, 1, actor);
    expect(verified).toMatchObject({ verificationStatus: 'VERIFIED', version: 2 });
    const rejected = await service.rejectName(villageId, created.id, 2, actor);
    expect(rejected).toMatchObject({ verificationStatus: 'REJECTED', version: 3 });

    expect(await row(created.id)).toMatchObject({ verificationStatus: 'REJECTED', version: 3, updatedById: userId });
    const audits = await auditRows([created.id]);
    expect(audits.map(a => a.action).sort()).toEqual(['CREATE', 'REJECT', 'VERIFY']);
    const verify = audits.find(a => a.action === 'VERIFY');
    expect(verify?.before).toMatchObject({ verificationStatus: 'PENDING', version: 1 });
    expect(verify?.after).toMatchObject({ verificationStatus: 'VERIFIED', version: 2 });
    expect(verify?.actorId).toBe(userId);

    // The public village detail exposes the state the name endpoints need (version, status), no creator id.
    const { villageRepository } = await import('../../src/modules/villages/villages.repository.js');
    const listed = (await villageRepository.findDetails({ id: villageId }))?.names.find(n => n.id === created.id);
    expect(listed).toMatchObject({ verificationStatus: 'REJECTED', version: 3 });
    expect(listed).not.toHaveProperty('createdById');
  }));

  it('a stale version is a 409 and writes nothing; the same decision again needs the new version', safeTest(async () => {
    const villageId = await newVillage('stale');
    const created = await service.addName(villageId, nameInput('Stale'), actor);
    await service.verifyName(villageId, created.id, 1, actor);

    await expect(service.verifyName(villageId, created.id, 1, actor)).rejects.toMatchObject({ statusCode: 409, code: 'VERSION_CONFLICT' });
    expect(await row(created.id)).toMatchObject({ version: 2 });
    expect(await auditRows([created.id])).toHaveLength(2);

    await expect(service.verifyName(villageId, created.id, 2, actor)).resolves.toMatchObject({ version: 3 });
    expect(await auditRows([created.id])).toHaveLength(3);
  }));

  it('two reviewers deciding at the same moment with the same version: one wins, the other gets 409, one audit row', safeTest(async () => {
    const villageId = await newVillage('race');
    const created = await service.addName(villageId, nameInput('Race'), actor);

    const results = await Promise.allSettled([
      service.verifyName(villageId, created.id, 1, actor),
      service.rejectName(villageId, created.id, 1, actor),
    ]);

    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(refused?.reason).toMatchObject({ statusCode: 409, code: 'VERSION_CONFLICT' });
    expect(await row(created.id)).toMatchObject({ version: 2 });
    expect((await auditRows([created.id])).filter(a => a.action !== 'CREATE')).toHaveLength(1);
  }));

  it('a deleted village, a deleted name and a name of another village are 404, before the version is looked at', safeTest(async () => {
    const villageId = await newVillage('gone');
    const otherVillageId = await newVillage('gone-other');
    const created = await service.addName(villageId, nameInput('Gone'), actor);
    const elsewhere = await service.addName(otherVillageId, nameInput('Elsewhere'), actor);

    await expect(service.verifyName(villageId, elsewhere.id, 99, actor)).rejects.toMatchObject({ statusCode: 404 });

    await db.villageName.update({ where: { id: created.id }, data: { deletedAt: new Date() } });
    await expect(service.rejectName(villageId, created.id, 99, actor)).rejects.toMatchObject({ statusCode: 404 });

    const live = await service.addName(villageId, nameInput('Live'), actor);
    await db.village.update({ where: { id: villageId }, data: { deletedAt: new Date() } });
    await expect(service.verifyName(villageId, live.id, 1, actor)).rejects.toMatchObject({ statusCode: 404 });

    expect(await row(live.id)).toMatchObject({ verificationStatus: 'PENDING', version: 1 });
    expect((await auditRows([created.id, live.id, elsewhere.id])).filter(a => a.action !== 'CREATE')).toHaveLength(0);
  }));
});

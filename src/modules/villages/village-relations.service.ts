import {
  AuditAction,
  PlaceType,
  Prisma,
  VerificationStatus,
  type NearbyPlace as NearbyPlaceRecord,
  type VillageName,
} from '@prisma/client';
import { AppError, NotFoundError, ValidationError } from '../../shared/errors.js';
import {
  villageRepository,
  type NearbyPlaceCreateData,
  type VillageNameWriteData,
  type VillageRepository,
  type VillageWriteRepository,
} from './villages.repository.js';
import { villageAudit, type VillageAuditRecorder } from './villages.audit.js';
import { assertCanEdit } from './villages.permissions.js';
import { unprocessable, versionConflict, villageNotFound } from './villages.errors.js';
import type { CreateNearbyPlaceInput, CreateVillageNameInput, UpdateVillageNameInput } from './villages.schemas.js';
import type { WriteActor } from './villages.service.js';

export type VillageNameResponse = Omit<VillageName, 'createdById' | 'updatedById' | 'deletedAt'>;
export type NearbyPlaceResponse = Omit<NearbyPlaceRecord, 'distanceKm'> & { distanceKm: number | null };

function nameNotFound(): NotFoundError {
  return new NotFoundError('Village name not found');
}

function relationNotFound(): NotFoundError {
  return new NotFoundError('Nearby relation not found');
}

function relationExists(): AppError {
  return new AppError(409, 'NEARBY_RELATION_EXISTS', 'These two villages are already related', [
    { field: 'relatedVillageId', message: 'A relation between these villages already exists (in either direction)' },
  ]);
}

function placeNameExists(): AppError {
  return new AppError(409, 'NEARBY_PLACE_NAME_EXISTS', 'This village already has a nearby place with this name', [
    { field: 'placeName', message: 'Place name is already used for this village' },
  ]);
}

function nameExists(): AppError {
  return new AppError(409, 'VILLAGE_NAME_EXISTS', 'This village already has this name in this language', [
    { field: 'name', message: 'Name already exists for this village and language' },
  ]);
}

/** Name of the partial unique index on village_names (see the migration 20261201120000_village_names_unique_active). */
const NAME_UNIQUE_INDEX = 'village_names_village_language_name_active_key';

/**
 * The database side of the duplicate-name rule. The check in assertNameRules gives the normal answer; this catches
 * two simultaneous requests that both passed it. Prisma reports an index it does not model as P2002 whose target is
 * the index name or the column list (with the lower() expression split into pieces), so both are recognised.
 */
function nameUniqueViolation(err: unknown): AppError | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return null;

  const target = String(err.meta?.target ?? '');
  if (target.includes(NAME_UNIQUE_INDEX) || (target.includes('village_id') && target.includes('language'))) {
    return nameExists();
  }

  return null;
}

function selfRelation(): AppError {
  return unprocessable('NEARBY_SELF_RELATION', 'relatedVillageId', 'A village cannot be nearby to itself');
}

/**
 * Backstop for races the pre-checks can't close. Verified against the real database:
 * - the (village_id, place_name) unique key comes back as P2002 with target ["village_id", "place_name"];
 * - the pair index on (LEAST, GREATEST) is an expression index Prisma doesn't model, but Postgres still reports
 *   a unique violation, which Prisma surfaces as P2002 with the expression split into pieces
 *   (["LEAST(village_id", "related_village_id)", ...]);
 * - the not-self CHECK constraint is not a known Prisma error at all: it arrives as
 *   PrismaClientUnknownRequestError with no code, so it can only be recognised by its constraint name.
 */
function nearbyConstraintViolation(err: unknown): AppError | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = String(err.meta?.target ?? '');
    if (target.includes('LEAST') || target.includes('GREATEST')) return relationExists();
    if (target.includes('place_name') || target.includes('placeName')) return placeNameExists();
  }

  if (err instanceof Prisma.PrismaClientUnknownRequestError && err.message.includes('nearby_places_not_self_check')) {
    return selfRelation();
  }

  return null;
}

function toNameResponse(row: VillageName): VillageNameResponse {
  const { createdById: _createdById, updatedById: _updatedById, deletedAt: _deletedAt, ...name } = row;
  return name;
}

function toNearbyResponse(row: NearbyPlaceRecord): NearbyPlaceResponse {
  return { ...row, distanceKm: row.distanceKm?.toNumber() ?? null };
}

/**
 * 404 unless the village exists and is not soft-deleted. Inside the transaction `exists` holds a
 * FOR SHARE lock until commit, so a concurrent soft delete cannot slip in between this check and the write.
 */
async function ensureVillageActive(repository: VillageRepository, tx: Prisma.TransactionClient, villageId: string) {
  if (!(await repository.exists(villageId, tx))) throw villageNotFound();
}

/** A name of another village is reported exactly like a missing one, so ids of other villages' names don't leak. */
async function loadName(writes: VillageWriteRepository, villageId: string, nameId: string): Promise<VillageName> {
  const name = await writes.findNameById(nameId);
  if (!name || name.deletedAt || name.villageId !== villageId) throw nameNotFound();

  return name;
}

/** Rules on the final state of a name: for an update, fields missing from the body keep their stored value. */
async function assertNameRules(
  writes: VillageWriteRepository,
  villageId: string,
  changes: VillageNameWriteData,
  current: VillageName | null,
): Promise<void> {
  const name = changes.name ?? current?.name ?? '';
  const language = changes.language ?? current?.language ?? '';
  const periodFrom = changes.periodFrom !== undefined ? changes.periodFrom : (current?.periodFrom ?? null);
  const periodTo = changes.periodTo !== undefined ? changes.periodTo : (current?.periodTo ?? null);

  // The schema only sees the body; a PATCH that sends one end of the period is checked against the stored other end.
  if (periodFrom !== null && periodTo !== null && periodFrom > periodTo) {
    throw new ValidationError('Request validation failed', [
      { field: 'periodFrom', message: 'periodFrom must be less than or equal to periodTo' },
    ]);
  }

  // Only checked when the source is being set, so an unrelated edit isn't blocked by a source deleted later.
  if (changes.sourceId && !(await writes.sourceExists(changes.sourceId))) {
    throw unprocessable('SOURCE_NOT_FOUND', 'sourceId', 'Source does not exist');
  }

  // Checked here first for a clear answer in the normal case. The partial unique index on village_names is what
  // actually closes the race between two simultaneous requests: its violation is mapped to the same 409 below.
  if (changes.name !== undefined || changes.language !== undefined) {
    if (await writes.nameTaken(villageId, name, language, current?.id)) {
      throw nameExists();
    }
  }
}

export class VillageRelationsService {
  constructor(
    private readonly repository: VillageRepository = villageRepository,
    private readonly audit: VillageAuditRecorder = villageAudit,
  ) {}

  // --- Alternate names: soft delete and optimistic locking, like villages ---

  /** New names start as PENDING at version 1 (database defaults). */
  async addName(villageId: string, input: CreateVillageNameInput, actor: WriteActor): Promise<VillageNameResponse> {
    try {
      return await this.repository.transaction(async (writes, tx) => {
        await ensureVillageActive(this.repository, tx, villageId);
        await assertNameRules(writes, villageId, input, null);

        const created = await writes.createName({ ...input, villageId, createdById: actor.userId });
        await this.recordAudit(tx, actor, 'village_name', AuditAction.CREATE, created.id, null, created);
        return toNameResponse(created);
      });
    } catch (err) {
      // The transaction has rolled back, so no name and no audit row were written for the losing request.
      throw nameUniqueViolation(err) ?? err;
    }
  }

  /** Any edit bumps version and sends the name back to PENDING for review. */
  async updateName(
    villageId: string,
    nameId: string,
    input: UpdateVillageNameInput,
    actor: WriteActor,
  ): Promise<VillageNameResponse> {
    const { version, ...changes } = input;

    try {
      return await this.repository.transaction(async (writes, tx) => {
        await ensureVillageActive(this.repository, tx, villageId);
        const before = await loadName(writes, villageId, nameId);
        // 404 (above), then 403, then 409: the same order as for a village. An editor may only edit a name they
        // created that is still PENDING; adding a name and the nearby places are not subject to this rule.
        assertCanEdit(before, actor, 'alternate name');
        if (before.version !== version) throw versionConflict(before.version, 'village name');

        await assertNameRules(writes, villageId, changes, before);

        const changed = await writes.updateNameIfVersion(
          nameId,
          version,
          { ...changes, verificationStatus: VerificationStatus.PENDING },
          actor.userId,
        );
        if (changed === 0) {
          // Changed or deleted by a concurrent request after loadName.
          const current = await writes.findNameById(nameId);
          if (!current || current.deletedAt) throw nameNotFound();
          throw versionConflict(current.version, 'village name');
        }

        const after = await writes.findNameById(nameId);
        if (!after) throw nameNotFound();

        await this.recordAudit(tx, actor, 'village_name', AuditAction.UPDATE, nameId, before, after);
        return toNameResponse(after);
      });
    } catch (err) {
      throw nameUniqueViolation(err) ?? err;
    }
  }

  /**
   * Review decisions on an alternate name, the same as for a village: the role check is on the route
   * (REVIEWER, ADMIN); here a missing or deleted village or name is 404, then a stale `version` is 409.
   * Each decision bumps `version`; deciding the same thing again with the current version is allowed and
   * is recorded again, exactly like verify and reject on a village.
   */
  verifyName(villageId: string, nameId: string, version: number, actor: WriteActor): Promise<VillageNameResponse> {
    return this.decideName(villageId, nameId, version, VerificationStatus.VERIFIED, AuditAction.VERIFY, actor);
  }

  rejectName(villageId: string, nameId: string, version: number, actor: WriteActor): Promise<VillageNameResponse> {
    return this.decideName(villageId, nameId, version, VerificationStatus.REJECTED, AuditAction.REJECT, actor);
  }

  private async decideName(
    villageId: string,
    nameId: string,
    version: number,
    status: VerificationStatus,
    action: AuditAction,
    actor: WriteActor,
  ): Promise<VillageNameResponse> {
    return this.repository.transaction(async (writes, tx) => {
      await ensureVillageActive(this.repository, tx, villageId);
      const before = await loadName(writes, villageId, nameId);
      if (before.version !== version) throw versionConflict(before.version, 'village name');

      const changed = await writes.updateNameIfVersion(nameId, version, { verificationStatus: status }, actor.userId);
      if (changed === 0) {
        // Changed or deleted by a concurrent request after loadName.
        const current = await writes.findNameById(nameId);
        if (!current || current.deletedAt) throw nameNotFound();
        throw versionConflict(current.version, 'village name');
      }

      const after = await writes.findNameById(nameId);
      if (!after) throw nameNotFound();

      await this.recordAudit(tx, actor, 'village_name', action, nameId, before, after);
      return toNameResponse(after);
    });
  }

  /** Soft delete: the name stays for history but disappears from village details and search. */
  async removeName(villageId: string, nameId: string, actor: WriteActor): Promise<void> {
    await this.repository.transaction(async (writes, tx) => {
      await ensureVillageActive(this.repository, tx, villageId);
      const before = await loadName(writes, villageId, nameId);

      if ((await writes.softDeleteName(nameId, actor.userId)) === 0) throw nameNotFound();

      const after = await writes.findNameById(nameId);
      await this.recordAudit(tx, actor, 'village_name', AuditAction.DELETE, nameId, before, after);
    });
  }

  // --- Nearby places: hard delete, no version (team decision) ---
  // nearby_places has no source column in the schema, so these rows are an exception to the
  // "no fact without a source" rule. That exception was the team's decision, not this module's.

  async addNearby(villageId: string, input: CreateNearbyPlaceInput, actor: WriteActor): Promise<NearbyPlaceResponse> {
    // Checked before any query: the database would only report it as an uncoded CHECK violation.
    if ('relatedVillageId' in input && input.relatedVillageId === villageId) throw selfRelation();

    try {
      return await this.repository.transaction(async (writes, tx) => {
        await ensureVillageActive(this.repository, tx, villageId);

        let data: NearbyPlaceCreateData;
        if ('relatedVillageId' in input) {
          // Lock the related village too, so it cannot be soft-deleted while the relation is being written.
          const relatedActive = await this.repository.exists(input.relatedVillageId, tx);
          const related = relatedActive ? await writes.findById(input.relatedVillageId) : null;
          if (!related || related.deletedAt) {
            throw unprocessable('RELATED_VILLAGE_NOT_FOUND', 'relatedVillageId', 'Related village does not exist');
          }
          // The pair is stored once, whichever village it was recorded from.
          if (await writes.findRelationBetween(villageId, related.id)) throw relationExists();

          data = {
            villageId,
            relatedVillageId: related.id,
            placeName: related.nameAr,
            placeType: PlaceType.VILLAGE,
            relation: input.relation,
            distanceKm: input.distanceKm ?? null,
          };
        } else {
          data = {
            villageId,
            relatedVillageId: null,
            placeName: input.placeName,
            placeType: input.placeType,
            relation: input.relation,
            distanceKm: input.distanceKm ?? null,
          };
        }

        if (await writes.placeNameTaken(villageId, data.placeName)) throw placeNameExists();

        const created = await writes.createNearby(data);
        await this.recordAudit(tx, actor, 'nearby_place', AuditAction.CREATE, created.id, null, created);
        return toNearbyResponse(created);
      });
    } catch (err) {
      throw nearbyConstraintViolation(err) ?? err;
    }
  }

  /**
   * Hard delete. The audit row keeps the full `before`, which is what makes a hard delete acceptable:
   * the relation can be restored from the log.
   */
  async removeNearby(villageId: string, relationId: string, actor: WriteActor): Promise<void> {
    await this.repository.transaction(async (writes, tx) => {
      await ensureVillageActive(this.repository, tx, villageId);

      // The relation must involve the village in the URL, on either side; anything else is a 404.
      const before = await writes.findNearbyById(relationId);
      if (!before || (before.villageId !== villageId && before.relatedVillageId !== villageId)) {
        throw relationNotFound();
      }

      if ((await writes.deleteNearby(relationId)) === 0) throw relationNotFound();

      await this.recordAudit(tx, actor, 'nearby_place', AuditAction.DELETE, relationId, before, null);
    });
  }

  private recordAudit(
    tx: Prisma.TransactionClient,
    actor: WriteActor,
    entityType: 'village_name' | 'nearby_place',
    action: AuditAction,
    entityId: string,
    before: unknown,
    after: unknown,
  ): Promise<void> {
    return this.audit.record(tx, {
      entityType,
      entityId,
      action,
      actorId: actor.userId,
      before,
      after,
      requestId: actor.requestId,
    });
  }
}

export const villageRelationsService = new VillageRelationsService();

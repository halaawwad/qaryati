import type { Prisma, Role, Source, SourceType, VerificationStatus } from '@prisma/client';
import { prisma } from '../../shared/db.js';
import { AuditAction } from '@prisma/client';
import { recordAudit } from '../audit/audit.service.js';
import type { CreateSourceInput, DeleteSourceInput, ReviewSourceInput, UpdateSourceInput } from './sources.schemas.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';

export interface SourceCreateContext {
  actorId: string;
  requestId: string;
}

export interface SourceUpdateContext extends SourceCreateContext {
  role: Role;
}

export interface SourceDeletion {
  id: string;
  version: number;
  deletedAt: Date;
}

export type SourceDetails = Pick<Source,
  'id' | 'title' | 'author' | 'publisher' | 'year' | 'url' | 'sourceType' |
  'citationText' | 'verificationStatus' | 'version' | 'createdAt' | 'updatedAt'
>;

export interface SourceListParams {
  filters: { sourceType?: SourceType; verificationStatus?: VerificationStatus; createdById?: string };
  skip: number;
  take: number;
}

export interface SourceRepository {
  review(id: string, input: ReviewSourceInput, target: 'VERIFIED' | 'REJECTED', context: SourceUpdateContext): Promise<SourceDetails>;
  softDelete(id: string, input: DeleteSourceInput, context: SourceUpdateContext): Promise<SourceDeletion>;
  update(id: string, input: UpdateSourceInput, context: SourceUpdateContext): Promise<SourceDetails>;
  create(input: CreateSourceInput, context: SourceCreateContext): Promise<SourceDetails>;
  findMany(params: SourceListParams): Promise<{ items: SourceDetails[]; total: number }>;
  /** Only active sources; a supplied transaction holds a shared row lock. */
  findById(id: string, client?: Prisma.TransactionClient): Promise<SourceDetails | null>;
}

const sourceSelect = {
  id: true, title: true, author: true, publisher: true, year: true, url: true,
  sourceType: true, citationText: true, verificationStatus: true, version: true,
  createdAt: true, updatedAt: true,
} satisfies Prisma.SourceSelect;

function auditUrl(value: string | null): string | null {
  if (value === null) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.username = '';
    url.password = '';
    // Omit all query parameters and fragments, including unrecognized secret names.
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    // Legacy malformed URLs must never be copied verbatim into Audit.
    return null;
  }
}

function updateSnapshot(source: SourceDetails): Prisma.InputJsonObject {
  return {
    id: source.id, title: source.title, sourceType: source.sourceType,
    author: source.author, publisher: source.publisher, year: source.year,
    url: auditUrl(source.url), citationText: source.citationText,
    verificationStatus: source.verificationStatus, version: source.version,
  };
}

export const sourceRepository: SourceRepository = {
  async review(id, input, target, context) {
    if (context.role !== 'REVIEWER' && context.role !== 'ADMIN') throw new ForbiddenError();
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM sources WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundError('Source not found');
      const current = await tx.source.findFirst({ where: { id, deletedAt: null }, select: sourceSelect });
      if (!current) throw new NotFoundError('Source not found');
      if (current.version !== input.expectedVersion) throw new ConflictError('Source version conflict');
      if (current.verificationStatus === target) return current;
      if (current.version >= 2147483647) throw new ConflictError('Source version exhausted');
      let updated: SourceDetails;
      try {
        updated = await tx.source.update({
          where: { id, deletedAt: null, version: input.expectedVersion, verificationStatus: current.verificationStatus },
          data: { verificationStatus: target, updatedById: context.actorId, version: { increment: 1 } },
          select: sourceSelect,
        });
      } catch (err) {
        if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2025') throw new ConflictError('Source changed during review');
        throw err;
      }
      await recordAudit({ entityType: 'Source', entityId: id, action: target === 'VERIFIED' ? AuditAction.VERIFY : AuditAction.REJECT,
        actorId: context.actorId, requestId: context.requestId, before: updateSnapshot(current), after: updateSnapshot(updated) }, tx);
      return updated;
    });
  },
  async softDelete(id, input, context) {
    if (context.role !== 'ADMIN') throw new ForbiddenError();
    return prisma.$transaction(async (tx) => {
      const select = { ...sourceSelect, deletedAt: true } satisfies Prisma.SourceSelect;
      const current = await tx.source.findFirst({ where: { id, deletedAt: null }, select });
      if (!current) throw new NotFoundError('Source not found');
      if (current.version !== input.expectedVersion) throw new ConflictError('Source version conflict');
      if (current.version >= 2147483647) throw new ConflictError('Source version exhausted');

      const deletedAt = new Date();
      let deleted: SourceDetails & { deletedAt: Date | null };
      try {
        deleted = await tx.source.update({
          where: { id, deletedAt: null, version: input.expectedVersion },
          data: { deletedAt, version: { increment: 1 }, updatedById: context.actorId },
          select,
        });
      } catch (err) {
        if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2025') {
          throw new ConflictError('Source changed during deletion');
        }
        throw err;
      }
      await recordAudit({
        entityType: 'Source', entityId: id, action: AuditAction.DELETE,
        actorId: context.actorId, requestId: context.requestId,
        before: { ...updateSnapshot(current), deletedAt: current.deletedAt?.toISOString() ?? null },
        after: { ...updateSnapshot(deleted), deletedAt: deleted.deletedAt?.toISOString() ?? null },
      }, tx);
      return { id: deleted.id, version: deleted.version, deletedAt };
    });
  },
  async update(id, input, context) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.source.findFirst({
        where: { id, deletedAt: null }, select: { ...sourceSelect, createdById: true },
      });
      if (!current) throw new NotFoundError('Source not found');

      const editor = context.role === 'EDITOR';
      // REJECTED is temporarily fail-closed until the team defines its editing policy.
      const allowed = editor
        ? current.verificationStatus === 'PENDING' && current.createdById === context.actorId
        : (context.role === 'REVIEWER' || context.role === 'ADMIN')
          && (current.verificationStatus === 'PENDING' || current.verificationStatus === 'VERIFIED');
      if (!allowed) throw new ForbiddenError('Direct editing is not permitted for this source');
      if (current.version !== input.expectedVersion) throw new ConflictError('Source version conflict');

      const changes = {
        title: input.title, sourceType: input.sourceType, author: input.author,
        publisher: input.publisher, year: input.year, url: input.url, citationText: input.citationText,
      };
      const changed = Object.entries(changes).some(([key, value]) =>
        value !== undefined && value !== current[key as keyof typeof changes]);
      // Do not expose the creator ID selected solely for authorization.
      const { createdById: _createdById, ...before } = current;
      if (!changed) return before;
      if (current.version >= 2147483647) throw new ConflictError('Source version exhausted');

      let updated: SourceDetails;
      try {
        updated = await tx.source.update({
          where: {
            id, deletedAt: null, version: input.expectedVersion,
            verificationStatus: current.verificationStatus,
            ...(editor ? { createdById: context.actorId } : {}),
          },
          data: { ...changes, updatedById: context.actorId, version: { increment: 1 } },
          select: sourceSelect,
        });
      } catch (err) {
        // A failed conditional update means the record changed after our read.
        if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2025') {
          throw new ConflictError('Source changed during update');
        }
        throw err;
      }
      await recordAudit({
        entityType: 'Source', entityId: id, action: AuditAction.UPDATE,
        actorId: context.actorId, requestId: context.requestId,
        before: updateSnapshot(before), after: updateSnapshot(updated),
      }, tx);
      return updated;
    });
  },
  async create(input, context) {
    return prisma.$transaction(async (tx) => {
      const source = await tx.source.create({
        data: {
          title: input.title, sourceType: input.sourceType,
          author: input.author, publisher: input.publisher, year: input.year,
          url: input.url, citationText: input.citationText,
          createdById: context.actorId, updatedById: context.actorId,
          // Prisma supplies PENDING and version 1, along with ID and timestamps.
        },
        select: sourceSelect,
      });
      await recordAudit({
        entityType: 'Source', entityId: source.id, action: AuditAction.CREATE,
        actorId: context.actorId, requestId: context.requestId,
        after: {
          id: source.id, title: source.title, sourceType: source.sourceType,
          author: source.author, publisher: source.publisher, year: source.year,
          url: auditUrl(source.url), citationText: source.citationText,
          verificationStatus: source.verificationStatus, version: source.version,
        },
      }, tx);
      return source;
    });
  },
  async findMany(params) {
    const where = {
      deletedAt: null,
      sourceType: params.filters.sourceType,
      verificationStatus: params.filters.verificationStatus,
      createdById: params.filters.createdById,
    } satisfies Prisma.SourceWhereInput;

    return prisma.$transaction(async (tx) => {
      const [total, items] = await Promise.all([
        tx.source.count({ where }),
        tx.source.findMany({
          where,
          orderBy: [{ title: 'asc' }, { id: 'asc' }],
          skip: params.skip,
          take: params.take,
          select: sourceSelect,
        }),
      ]);
      return { items, total };
    });
  },

  async findById(id, client) {
    if (client) {
      // Protect deleted_at as well as the FK key until the dependent write commits.
      const rows = await client.$queryRaw<{ id: string }[]>`
        SELECT id FROM sources WHERE id = ${id}::uuid AND deleted_at IS NULL FOR SHARE
      `;
      if (rows.length === 0) return null;
    }
    return (client ?? prisma).source.findFirst({
      where: { id, deletedAt: null },
      select: sourceSelect,
    });
  },
};

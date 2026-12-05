import type { Prisma } from '@prisma/client';
import { NotFoundError } from '../../shared/errors.js';
import { buildPaginationMeta, parsePagination, type PaginationMeta } from '../../shared/pagination.js';
import { sourceRepository, type SourceDetails, type SourceRepository, type SourceCreateContext, type SourceUpdateContext, type SourceDeletion } from './sources.repository.js';
import type { CreateSourceInput, DeleteSourceInput, ListSourcesQuery, ReviewSourceInput, UpdateSourceInput } from './sources.schemas.js';

export interface SourceListResult {
  items: SourceDetails[];
  meta: PaginationMeta;
}

export class SourceService {
  constructor(private readonly repository: SourceRepository = sourceRepository) {}

  review(id: string, input: ReviewSourceInput, target: 'VERIFIED' | 'REJECTED', context: SourceUpdateContext): Promise<SourceDetails> {
    return this.repository.review(id, input, target, context);
  }

  softDelete(id: string, input: DeleteSourceInput, context: SourceUpdateContext): Promise<SourceDeletion> {
    return this.repository.softDelete(id, input, context);
  }

  update(id: string, input: UpdateSourceInput, context: SourceUpdateContext): Promise<SourceDetails> {
    return this.repository.update(id, input, context);
  }

  create(input: CreateSourceInput, context: SourceCreateContext): Promise<SourceDetails> {
    return this.repository.create(input, context);
  }

  async list(query: ListSourcesQuery, createdById?: string): Promise<SourceListResult> {
    const pagination = parsePagination(query);
    const result = await this.repository.findMany({
      filters: { sourceType: query.sourceType, verificationStatus: query.verificationStatus, createdById },
      skip: pagination.skip,
      take: pagination.take,
    });
    return { items: result.items, meta: buildPaginationMeta(result.total, pagination) };
  }

  /** A supplied transaction holds a shared row lock to protect a dependent write. */
  async getById(id: string, client?: Prisma.TransactionClient): Promise<SourceDetails> {
    const source = await this.repository.findById(id, client);
    if (!source) throw new NotFoundError('Source not found');
    return source;
  }
}

export const sourceService = new SourceService();

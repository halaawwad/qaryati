import { FacilityType, LandmarkType } from '@prisma/client';
import { NotFoundError } from '../../shared/errors.js';
import { villageStatisticsRepository, type StatisticsRow, type VillageStatisticsRepository } from './village-statistics.repository.js';

interface RecordCounts<T extends string> {
  total: number;
  byType: Array<{ type: T; count: number }>;
}

export interface VillageStatistics {
  villageId: string;
  landmarks: RecordCounts<LandmarkType>;
  facilities: RecordCounts<FacilityType>;
}

function counts<T extends string>(types: T[], rows: StatisticsRow[]): RecordCounts<T> {
  const grouped = new Map<string, bigint>();
  for (const row of rows) {
    if (row.type === null || !types.includes(row.type as T) || row.count < 0n || grouped.has(row.type)) {
      throw new Error('Invalid village statistics aggregate');
    }
    grouped.set(row.type, row.count);
  }
  let total = 0n;
  const byType = types.map(type => {
    const count = grouped.get(type) ?? 0n;
    total += count;
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Village statistics count exceeds JSON safe integer range');
    return { type, count: Number(count) };
  });
  return { total: Number(total), byType };
}

export class VillageStatisticsService {
  constructor(private readonly repository: VillageStatisticsRepository = villageStatisticsRepository) {}

  async get(id: string): Promise<VillageStatistics> {
    const rows = await this.repository.aggregate(id);
    if (!rows.some(row => row.resource === 'village')) throw new NotFoundError('Village not found');
    return {
      villageId: id,
      // Prisma enum declaration order is stable; SQL row order is deliberately irrelevant.
      landmarks: counts(Object.values(LandmarkType), rows.filter(row => row.resource === 'landmarks')),
      facilities: counts(Object.values(FacilityType), rows.filter(row => row.resource === 'facilities')),
    };
  }
}

export const villageStatisticsService = new VillageStatisticsService();

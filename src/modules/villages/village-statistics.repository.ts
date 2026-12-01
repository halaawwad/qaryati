import { prisma } from '../../shared/db.js';

export interface StatisticsRow {
  resource: 'village' | 'landmarks' | 'facilities';
  type: string | null;
  count: bigint;
}

export interface VillageStatisticsRepository {
  aggregate(id: string): Promise<StatisticsRow[]>;
}

export const villageStatisticsRepository: VillageStatisticsRepository = {
  aggregate(id) {
    // One PostgreSQL statement snapshot covers existence and both aggregates.
    // The sentinel distinguishes an empty active village from a missing/deleted one.
    // Independent GROUP BY branches avoid landmark × facility join multiplication.
    return prisma.$queryRaw<StatisticsRow[]>`
      WITH target AS (
        SELECT id FROM villages WHERE id = ${id}::uuid AND deleted_at IS NULL
      )
      SELECT 'village'::text AS resource, NULL::text AS type, 0::bigint AS count FROM target
      UNION ALL
      SELECT 'landmarks'::text, l.landmark_type::text, COUNT(*)
      FROM landmarks l JOIN target v ON v.id = l.village_id
      WHERE l.deleted_at IS NULL
      GROUP BY l.landmark_type
      UNION ALL
      SELECT 'facilities'::text, f.facility_type::text, COUNT(*)
      FROM facilities f JOIN target v ON v.id = f.village_id
      WHERE f.deleted_at IS NULL
      GROUP BY f.facility_type
    `;
  },
};

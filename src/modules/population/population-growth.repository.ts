import { prisma } from '../../shared/db.js';

export interface GrowthRow {
  reference_year: number | null;
  population: number | null;
  is_estimate: boolean | null;
  source_id: string | null;
  previous_year: number | null;
  previous_population: number | null;
  change: number | null;
  percent_change: number | null;
}

export interface PopulationGrowthRepository {
  growth(villageId: string): Promise<GrowthRow[]>;
}

export const populationGrowthRepository: PopulationGrowthRepository = {
  growth(villageId) {
    // Raw SQL because LAG() is a window function, which Prisma's query builder cannot express.
    // The village is the driving row: a missing or deleted village returns no rows (404), and an
    // active village without records returns one row of NULLs (an empty history).
    // Only the preferred record of each year is used, so a year never counts twice.
    return prisma.$queryRaw<GrowthRow[]>`
      SELECT
        g.reference_year,
        g.population,
        g.is_estimate,
        g.source_id::text AS source_id,
        g.previous_year,
        g.previous_population,
        (g.population - g.previous_population) AS change,
        CASE WHEN g.previous_population > 0
          THEN ROUND((g.population - g.previous_population) * 100.0 / g.previous_population, 2)::float8
        END AS percent_change
      FROM (
        SELECT
          p.reference_year,
          p.population,
          p.is_estimate,
          p.source_id,
          LAG(p.reference_year) OVER (ORDER BY p.reference_year) AS previous_year,
          LAG(p.population) OVER (ORDER BY p.reference_year) AS previous_population
        FROM villages v
        LEFT JOIN population_records p
          ON p.village_id = v.id AND p.deleted_at IS NULL AND p.is_preferred
        WHERE v.id = ${villageId}::uuid AND v.deleted_at IS NULL
      ) AS g
      ORDER BY g.reference_year
    `;
  },
};

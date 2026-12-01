import { NotFoundError } from '../../shared/errors.js';
import { populationGrowthRepository, type GrowthRow, type PopulationGrowthRepository } from './population-growth.repository.js';

export interface GrowthPoint {
  referenceYear: number;
  population: number;
  isEstimate: boolean;
  sourceId: string;
  previousYear: number | null;
  previousPopulation: number | null;
  change: number | null;
  percentChange: number | null;
}

export interface PopulationGrowth {
  villageId: string;
  records: GrowthPoint[];
  summary: {
    fromYear: number;
    toYear: number;
    change: number;
    percentChange: number | null;
  } | null;
}

/**
 * Percentage change to two decimals, rounded half away from zero exactly like PostgreSQL's
 * ROUND(numeric, 2) used for each year, so the summary and the yearly values never disagree
 * (Math.round would turn -0.005 into -0 instead of -0.01). Integer arithmetic avoids float error.
 * null when the base is not positive (population is always positive, but a zero base has no percentage).
 */
export function percentChange(from: number, to: number): number | null {
  if (from <= 0) return null;
  const numerator = BigInt(to - from) * 10000n;
  const base = BigInt(from);
  const magnitude = (2n * (numerator < 0n ? -numerator : numerator) + base) / (2n * base);
  const hundredths = numerator < 0n ? -magnitude : magnitude;
  return Number(hundredths) / 100;
}

function toPoint(row: GrowthRow): GrowthPoint {
  return {
    referenceYear: row.reference_year as number,
    population: row.population as number,
    isEstimate: row.is_estimate as boolean,
    sourceId: row.source_id as string,
    previousYear: row.previous_year,
    previousPopulation: row.previous_population,
    change: row.change,
    percentChange: row.percent_change,
  };
}

export class PopulationGrowthService {
  constructor(private readonly repository: PopulationGrowthRepository = populationGrowthRepository) {}

  /** Year-over-year change of a village's preferred population records, oldest first. */
  async get(villageId: string): Promise<PopulationGrowth> {
    const rows = await this.repository.growth(villageId);
    if (rows.length === 0) throw new NotFoundError('Village not found');

    const records = rows.filter(row => row.reference_year !== null).map(toPoint);
    const first = records[0];
    const last = records[records.length - 1];
    const summary = first && last && records.length > 1
      ? {
          fromYear: first.referenceYear,
          toYear: last.referenceYear,
          change: last.population - first.population,
          percentChange: percentChange(first.population, last.population),
        }
      : null;

    return { villageId, records, summary };
  }
}

export const populationGrowthService = new PopulationGrowthService();

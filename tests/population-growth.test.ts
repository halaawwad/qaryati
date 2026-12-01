import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
const db = vi.hoisted(() => ({ queryRaw: vi.fn() }));
vi.mock('../src/shared/db.js', () => ({ prisma: { $queryRaw: db.queryRaw } }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));
import { populationGrowthRepository, type GrowthRow } from '../src/modules/population/population-growth.repository.js';
import { PopulationGrowthService, percentChange } from '../src/modules/population/population-growth.service.js';

const villageId = '22222222-2222-4222-8222-222222222222';
const sourceId = '33333333-3333-4333-8333-333333333333';

function row(year: number, population: number, previous?: [number, number]): GrowthRow {
  const [previousYear, previousPopulation] = previous ?? [null, null];
  const change = previousPopulation === null ? null : population - previousPopulation;
  return {
    reference_year: year, population, is_estimate: true, source_id: sourceId,
    previous_year: previousYear, previous_population: previousPopulation, change,
    percent_change: previousPopulation === null ? null : Math.round((change as number) * 10000 / previousPopulation) / 100,
  };
}
const emptyVillage: GrowthRow = {
  reference_year: null, population: null, is_estimate: null, source_id: null,
  previous_year: null, previous_population: null, change: null, percent_change: null,
};

beforeEach(() => { vi.resetAllMocks(); });

describe('population growth service', () => {
  it('maps year-over-year rows and summarises first to last year', async () => {
    const service = new PopulationGrowthService({ growth: async () => [row(2017, 11581), row(2018, 11805, [2017, 11581]), row(2021, 12503, [2018, 11805])] });
    await expect(service.get(villageId)).resolves.toEqual({
      villageId,
      records: [
        { referenceYear: 2017, population: 11581, isEstimate: true, sourceId, previousYear: null, previousPopulation: null, change: null, percentChange: null },
        { referenceYear: 2018, population: 11805, isEstimate: true, sourceId, previousYear: 2017, previousPopulation: 11581, change: 224, percentChange: 1.93 },
        { referenceYear: 2021, population: 12503, isEstimate: true, sourceId, previousYear: 2018, previousPopulation: 11805, change: 698, percentChange: 5.91 },
      ],
      summary: { fromYear: 2017, toYear: 2021, change: 922, percentChange: 7.96 },
    });
  });

  it('returns an empty history and no summary for a village without records', async () => {
    const service = new PopulationGrowthService({ growth: async () => [emptyVillage] });
    await expect(service.get(villageId)).resolves.toEqual({ villageId, records: [], summary: null });
  });

  it('has no summary with a single year', async () => {
    const service = new PopulationGrowthService({ growth: async () => [row(2021, 12503)] });
    await expect(service.get(villageId)).resolves.toMatchObject({ records: [{ referenceYear: 2021, change: null }], summary: null });
  });

  it('returns 404 when the village does not exist or is deleted (no rows)', async () => {
    const service = new PopulationGrowthService({ growth: async () => [] });
    await expect(service.get(villageId)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });
});

describe('percentChange', () => {
  it('rounds half away from zero like PostgreSQL ROUND(numeric, 2), also for negative growth', () => {
    expect(percentChange(20000, 19999)).toBe(-0.01); // -0.005 %: Math.round would give -0
    expect(percentChange(20000, 20001)).toBe(0.01); // +0.005 %
    expect(percentChange(20100, 19999)).toBe(-0.5); // -0.50248 %
    expect(percentChange(11581, 11805)).toBe(1.93);
    expect(percentChange(500, 500)).toBe(0);
  });

  it('is null when the base population is zero or negative', () => {
    expect(percentChange(0, 100)).toBeNull();
    expect(percentChange(-5, 100)).toBeNull();
  });
});

describe('population growth repository', () => {
  it('uses LAG over preferred, non-deleted records of an active village, with the id bound as a parameter', async () => {
    db.queryRaw.mockResolvedValue([]);
    await populationGrowthRepository.growth(villageId);
    const [strings, ...values] = db.queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join('?').replace(/\s+/g, ' ');
    expect(values).toEqual([villageId]);
    expect(sql).toContain('LAG(p.reference_year) OVER (ORDER BY p.reference_year)');
    expect(sql).toContain('LAG(p.population) OVER (ORDER BY p.reference_year)');
    expect(sql).toContain('p.deleted_at IS NULL AND p.is_preferred');
    expect(sql).toContain('v.id = ?::uuid AND v.deleted_at IS NULL');
  });
});

describe('population growth HTTP', () => {
  async function app() {
    vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('LOG_LEVEL', 'silent'); vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost/test'); vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
    vi.stubEnv('JWT_ACCESS_SECRET', 'population-growth-test-secret-at-least-32-chars');
    return (await import('../src/app.js')).createApp();
  }

  it('is public and returns the growth series', async () => {
    db.queryRaw.mockResolvedValue([row(2017, 11581), row(2018, 11805, [2017, 11581])]);
    const response = await request(await app()).get(`/api/v1/villages/${villageId}/population-growth`);
    expect(response.status).toBe(200);
    expect(response.body.data.records).toHaveLength(2);
    expect(response.body.data.summary).toEqual({ fromYear: 2017, toYear: 2018, change: 224, percentChange: 1.93 });
  });

  it('rejects an invalid village id before querying', async () => {
    const response = await request(await app()).get('/api/v1/villages/not-a-uuid/population-growth');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(db.queryRaw).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing village', async () => {
    db.queryRaw.mockResolvedValue([]);
    const response = await request(await app()).get(`/api/v1/villages/${villageId}/population-growth`);
    expect(response.status).toBe(404);
  });
});

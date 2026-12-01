import { FacilityType, LandmarkType, Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
const db = vi.hoisted(() => ({ queryRaw: vi.fn() }));
vi.mock('../src/shared/db.js', () => ({ prisma: { $queryRaw: db.queryRaw } }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));
import { villageStatisticsRepository, type StatisticsRow } from '../src/modules/villages/village-statistics.repository.js';
import { VillageStatisticsService } from '../src/modules/villages/village-statistics.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const sentinel: StatisticsRow = { resource: 'village', type: null, count: 0n };
beforeEach(() => { vi.resetAllMocks(); });

describe('statistics service', () => {
  it('fills all enums with zero counts in declaration order and serializes without bigint', async () => {
    const result = await new VillageStatisticsService({ aggregate: async () => [sentinel] }).get(id);
    expect(result).toEqual({ villageId: id,
      landmarks: { total: 0, byType: Object.values(LandmarkType).map(type => ({ type, count: 0 })) },
      facilities: { total: 0, byType: Object.values(FacilityType).map(type => ({ type, count: 0 })) } });
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it('maps every enum independently of SQL ordering and sums exact totals', async () => {
    const rows: StatisticsRow[] = [sentinel,
      ...Object.values(LandmarkType).map((type, i) => ({ resource: 'landmarks' as const, type, count: BigInt(i + 1) })),
      ...Object.values(FacilityType).map((type, i) => ({ resource: 'facilities' as const, type, count: BigInt(i + 2) }))];
    const result = await new VillageStatisticsService({ aggregate: async () => rows.reverse() }).get(id);
    expect(result.landmarks.total).toBe(28); expect(result.facilities.total).toBe(35);
    expect(result.landmarks.byType.map(x => x.type)).toEqual(Object.values(LandmarkType));
    expect(result.facilities.byType.map(x => x.count)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });
  it('returns 404 for no active village sentinel', async () => {
    await expect(new VillageStatisticsService({ aggregate: async () => [] }).get(id)).rejects.toMatchObject({ statusCode: 404 });
  });
  it('supports the maximum safe total', async () => {
    const result = await new VillageStatisticsService({ aggregate: async () => [sentinel,
      { resource: 'facilities', type: 'OTHER', count: BigInt(Number.MAX_SAFE_INTEGER) }] }).get(id);
    expect(result.facilities.total).toBe(Number.MAX_SAFE_INTEGER);
  });
  it('rejects an unsafe sum instead of silently rounding', async () => {
    await expect(new VillageStatisticsService({ aggregate: async () => [sentinel,
      { resource: 'facilities', type: 'OTHER', count: BigInt(Number.MAX_SAFE_INTEGER) },
      { resource: 'facilities', type: 'SCHOOL', count: 1n }] }).get(id)).rejects.toThrow('safe integer');
  });
  it.each([{ type: 'UNKNOWN', count: 1n }, { type: 'OTHER', count: -1n }])('rejects invalid aggregate $type', async row => {
    await expect(new VillageStatisticsService({ aggregate: async () => [sentinel, { resource: 'landmarks', ...row }] }).get(id)).rejects.toThrow('Invalid');
  });
});

describe('statistics repository', () => {
  it('binds the id once in one statement with independent grouped branches and active-row checks', async () => {
    db.queryRaw.mockResolvedValue([sentinel]);
    expect(await villageStatisticsRepository.aggregate(id)).toEqual([sentinel]);
    expect(db.queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = db.queryRaw.mock.calls[0]!;
    const sql = Prisma.sql(strings, ...values);
    expect(sql.values).toEqual([id]); expect(sql.text).not.toContain(id);
    expect(sql.text).toContain('$1::uuid');
    expect(sql.text).toContain('GROUP BY l.landmark_type'); expect(sql.text).toContain('GROUP BY f.facility_type');
    for (const condition of ['deleted_at IS NULL', 'l.deleted_at IS NULL', 'f.deleted_at IS NULL']) expect(sql.text).toContain(condition);
    expect(sql.text).not.toContain('verification_status');
    expect(sql.text.match(/UNION ALL/g)).toHaveLength(2);
  });
});

describe('statistics HTTP', () => {
  async function app() {
    vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('LOG_LEVEL', 'silent'); vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost/test'); vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
    vi.stubEnv('JWT_ACCESS_SECRET', 'statistics-test-secret-at-least-32-characters');
    return (await import('../src/app.js')).createApp();
  }
  it('is public and returns populated counts with the request id', async () => {
    db.queryRaw.mockResolvedValue([sentinel, { resource: 'landmarks', type: 'SPRING', count: 2n }]);
    const response = await request(await app()).get(`/api/v1/villages/${id}/statistics`).set('X-Request-Id', 'stats-test');
    expect(response.status).toBe(200); expect(response.headers['x-request-id']).toBe('stats-test');
    expect(response.body.data.landmarks.total).toBe(2); expect(response.body.data.facilities.total).toBe(0);
    expect(response.body.data.villageId).toBe(id);
  });
  it('returns an empty complete contract', async () => {
    db.queryRaw.mockResolvedValue([sentinel]);
    const response = await request(await app()).get(`/api/v1/villages/${id}/statistics`);
    expect(response.status).toBe(200); expect(response.body.data.landmarks.byType).toHaveLength(7);
    expect(response.body.data.facilities.byType.every((x: { count: number }) => x.count === 0)).toBe(true);
  });
  it('rejects invalid UUID before querying', async () => {
    const response = await request(await app()).get('/api/v1/villages/not-a-uuid/statistics');
    expect(response.status).toBe(400); expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(db.queryRaw).not.toHaveBeenCalled();
  });
  it.each(['missing', 'deleted'])('returns the shared 404 envelope for %s village', async () => {
    db.queryRaw.mockResolvedValue([]);
    const response = await request(await app()).get(`/api/v1/villages/${id}/statistics`).set('X-Request-Id', 'stats-missing');
    expect(response.status).toBe(404); expect(response.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: 'stats-missing', details: [] });
  });
  it('returns a controlled 500 without database details', async () => {
    db.queryRaw.mockRejectedValue(new Error('private database details'));
    const response = await request(await app()).get(`/api/v1/villages/${id}/statistics`);
    expect(response.status).toBe(500); expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('private database');
  });
});

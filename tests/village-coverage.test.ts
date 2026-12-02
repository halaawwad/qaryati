import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { CoverageRow, CoverageSection } from '../src/modules/villages/village-coverage.repository.js';
const db = vi.hoisted(() => ({ queryRaw: vi.fn() }));
vi.mock('../src/shared/db.js', () => ({ prisma: { $queryRaw: db.queryRaw } }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));
import { VillageCoverageService } from '../src/modules/villages/village-coverage.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const names: CoverageSection[] = ['population', 'historicalEvents', 'landmarks', 'heritage', 'economy', 'facilities'];
function rows(): CoverageRow[] { return names.map(section => ({ section, name_ar: 'Village', name_en: ' ', latitude_present: false, longitude_present: false, location_description: null, historical_overview: '\t', elevation_present: true, area_present: true, total: 0n, pending: 0n, verified: 0n, rejected: 0n, active_source: 0n, no_source: 0n, unavailable_source: 0n, earliest_year: null, latest_year: null, preferred: 0n, alternatives: 0n, distinct_years: 0n, estimates: 0n, needs_review: 0n })); }
beforeEach(() => vi.resetAllMocks());
describe('coverage service', () => {
  it('returns empty metrics, supported zero numeric fields, and deterministic flags', async () => {
    const service = new VillageCoverageService({ aggregate: async () => rows().reverse() });
    const result = await service.get(id);
    expect(result.fields).toMatchObject({ nameAr: 'PRESENT', nameEn: 'MISSING', coordinates: 'MISSING', elevationM: 'PRESENT', areaDunums: 'PRESENT', historicalOverview: 'MISSING' });
    expect(result.sections.landmarks.years).toEqual({ applicable: false, earliest: null, latest: null });
    expect(result.sections.population.distinctYears).toBe(0);
    expect(result.flags.map(f => f.code)).toEqual(['COORDINATES_MISSING', 'LOCATION_DESCRIPTION_MISSING', 'HISTORICAL_OVERVIEW_MISSING', 'NO_POPULATION_RECORDS', 'NO_HISTORICAL_EVENTS_RECORDED', 'NO_LANDMARKS_RECORDED', 'NO_HERITAGE_RECORDS', 'NO_ECONOMY_RECORDS', 'NO_FACILITIES_RECORDED']);
    expect(() => JSON.stringify(result)).not.toThrow(); expect(new Date(result.generatedAt).toISOString()).toBe(result.generatedAt);
  });
  it.each([[true, true, 'PRESENT'], [true, false, 'PARTIAL'], [false, true, 'PARTIAL'], [false, false, 'MISSING']] as const)('classifies coordinates', async (lat, lon, expected) => {
    const data = rows(); data[0]!.latitude_present = lat; data[0]!.longitude_present = lon;
    expect((await new VillageCoverageService({ aggregate: async () => data }).get(id)).fields.coordinates).toBe(expected);
  });
  it('reconciles verification and source counts and reports population alternatives', async () => {
    const data = rows(); Object.assign(data[0]!, { total: 3n, pending: 1n, verified: 1n, rejected: 1n, active_source: 2n, unavailable_source: 1n, preferred: 1n, alternatives: 2n, distinct_years: 2n, estimates: 1n, needs_review: 1n, earliest_year: 1900, latest_year: 2000 });
    const result = await new VillageCoverageService({ aggregate: async () => data }).get(id);
    expect(result.sections.population).toMatchObject({ total: 3, preferred: 1, alternatives: 2, distinctYears: 2, estimates: 1, needsReview: 1, sources: { active: 2, unassigned: 0, unavailable: 1 }, verification: { pending: 1, verified: 1, rejected: 1 }, years: { applicable: true, earliest: 1900, latest: 2000 } });
    expect(result.flags.map(f => f.code)).toContain('UNAVAILABLE_SOURCE_REFERENCES');
  });
  it('rejects missing villages and unsafe or inconsistent counts', async () => {
    await expect(new VillageCoverageService({ aggregate: async () => [] }).get(id)).rejects.toMatchObject({ statusCode: 404 });
    const data = rows(); data[0]!.total = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
    await expect(new VillageCoverageService({ aggregate: async () => data }).get(id)).rejects.toThrow('safe integer');
    data[0]!.total = 1n; await expect(new VillageCoverageService({ aggregate: async () => data }).get(id)).rejects.toThrow('Invalid coverage');
  });
  it('emits section flags in stable order with the right targets for all supported metrics', async () => {
    const data = rows(); for (const entry of data) Object.assign(entry, { total: 3n, pending: 1n, verified: 1n, rejected: 1n, active_source: 1n, no_source: 1n, unavailable_source: 1n, ...(entry.section === 'population' ? { preferred: 1n, alternatives: 2n, active_source: 2n, no_source: 0n } : {}) });
    const result = await new VillageCoverageService({ aggregate: async () => data }).get(id);
    expect(result.flags.slice(3).map(flag => [flag.code, flag.target])).toEqual(names.flatMap(name => [['UNVERIFIED_RECORDS_PRESENT', name], ...(name === 'population' ? [] : [['RECORDS_WITHOUT_SOURCES', name]]), ['UNAVAILABLE_SOURCE_REFERENCES', name]]));
    expect(result.flags.every(flag => flag.explanation.length > 0)).toBe(true);
  });
});
describe('coverage HTTP', () => {
  async function app() {
    vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('LOG_LEVEL', 'silent'); vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost/test'); vi.stubEnv('REDIS_URL', 'redis://localhost:6379'); vi.stubEnv('JWT_ACCESS_SECRET', 'coverage-test-secret-at-least-32-characters');
    return (await import('../src/app.js')).createApp();
  }
  it('is public and preserves request IDs', async () => {
    db.queryRaw.mockResolvedValue(rows()); const response = await request(await app()).get(`/api/v1/villages/${id}/coverage`).set('X-Request-Id', 'coverage-test');
    expect(response.status).toBe(200); expect(response.headers['x-request-id']).toBe('coverage-test'); expect(response.body.data.villageId).toBe(id); expect(db.queryRaw).toHaveBeenCalledTimes(1);
  });
  it('validates UUIDs before database access', async () => {
    const response = await request(await app()).get('/api/v1/villages/invalid/coverage'); expect(response.status).toBe(400); expect(response.body.error.code).toBe('VALIDATION_ERROR'); expect(db.queryRaw).not.toHaveBeenCalled();
  });
  it('returns standard 404 and controlled 500 responses', async () => {
    db.queryRaw.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('private database detail'));
    const server = await app(); expect((await request(server).get(`/api/v1/villages/${id}/coverage`)).status).toBe(404);
    const failure = await request(server).get(`/api/v1/villages/${id}/coverage`); expect(failure.status).toBe(500); expect(failure.body.error.code).toBe('INTERNAL_ERROR'); expect(JSON.stringify(failure.body)).not.toContain('private database detail');
  });
});

import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listEventsQuerySchema } from '../src/modules/events/events.schemas.js';
import { listHeritageQuerySchema } from '../src/modules/heritage/heritage.schemas.js';
import { listLandmarksQuerySchema } from '../src/modules/landmarks/landmarks.schemas.js';
import { parsePagination } from '../src/shared/pagination.js';

const services = vi.hoisted(() => ({
  events: { list: vi.fn() }, heritage: { list: vi.fn() }, landmarks: { list: vi.fn() },
}));
vi.mock('../src/modules/events/events.service.js', () => ({ eventService: services.events }));
vi.mock('../src/modules/heritage/heritage.service.js', () => ({ heritageService: services.heritage }));
vi.mock('../src/modules/landmarks/landmarks.service.js', () => ({ landmarkService: services.landmarks }));
vi.mock('../src/shared/db.js', () => ({ prisma: {} }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));

const villageId = '11111111-1111-4111-8111-111111111111';
const modules = [
  { name: 'events', schema: listEventsQuerySchema, service: services.events },
  { name: 'heritage', schema: listHeritageQuerySchema, service: services.heritage },
  { name: 'landmarks', schema: listLandmarksQuerySchema, service: services.landmarks },
];
const accepted = [
  { query: {}, page: 1, limit: 20, skip: 0 },
  { query: { page: '2', limit: '5' }, page: 2, limit: 5, skip: 5 },
  { query: { page: '2147483648', limit: '1' }, page: 2147483648, limit: 1, skip: 2147483647 },
  { query: { page: '107374183' }, page: 107374183, limit: 20, skip: 2147483640 },
  { query: { page: '21474837', limit: '100' }, page: 21474837, limit: 100, skip: 2147483600 },
  { query: { page: '21474837', limit: '1000' }, page: 21474837, limit: 100, skip: 2147483600 },
  { query: { limit: '1000' }, page: 1, limit: 100, skip: 0 },
];
const rejected = [
  { page: '2147483649', limit: '1' },
  { page: '107374184' },
  { page: '21474838', limit: '100' },
  { page: '21474838', limit: '1000' },
  { page: '9007199254740991', limit: '100' },
];
const message = 'Pagination offset must not exceed 2147483647';
let app: Express;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('LOG_LEVEL', 'silent');
  vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/test');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('JWT_ACCESS_SECRET', 'pagination-tests-secret-at-least-32-characters');
  vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
  app = (await import('../src/app.js')).createApp();
});
beforeEach(() => vi.resetAllMocks());

describe.each(modules)('$name pagination offset protection', ({ name, schema, service }) => {
  it.each(accepted)('accepts $query after defaults and effective limit capping', ({ query, page, limit, skip }) => {
    const parsed = schema.parse(query);
    expect(parsePagination(parsed)).toEqual({ page, limit, skip, take: limit });
  });

  it.each(rejected)('rejects an out-of-range or unsafe computed offset for %j', query => {
    const result = schema.safeParse(query);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['page'], message })]);
  });

  it.each(rejected)('returns the standard query.page HTTP validation error for %j', async query => {
    const response = await request(app).get(`/api/v1/villages/${villageId}/${name}`).query(query);
    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR', message: 'Request validation failed',
      details: [{ field: 'query.page', message }], requestId: expect.any(String),
    });
    expect(response.headers['x-request-id']).toBe(response.body.error.requestId);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('preserves normal pagination, filters, sorting and the response metadata', async () => {
    const meta = { page: 2, limit: 5, total: 12, totalPages: 3, hasNextPage: true, hasPrevPage: true };
    service.list.mockResolvedValue({ items: [], meta });
    const response = await request(app).get(`/api/v1/villages/${villageId}/${name}`).query({
      page: '2', limit: '5', search: ' spring ', verificationStatus: 'PENDING', sort: 'createdAt', order: 'desc',
    });
    expect(response.status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(villageId, {
      page: 2, limit: 5, search: 'spring', verificationStatus: 'PENDING', sort: 'createdAt', order: 'desc',
    });
    expect(response.body).toEqual({ data: [], meta });
  });
});

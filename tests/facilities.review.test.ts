import type { Express } from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, NotFoundError } from '../src/shared/errors.js';
const service = vi.hoisted(() => ({ review: vi.fn() }));
vi.mock('../src/modules/facilities/facilities.service.js', () => ({ facilitiesService: service }));
vi.mock('../src/shared/db.js', () => ({ prisma: {} }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));
const id = '22222222-2222-4222-8222-222222222222';
const actorId = '11111111-1111-4111-8111-111111111111';
const secret = 'synthetic-review-test-secret-at-least-32-characters';
let app: Express;
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('LOG_LEVEL', 'silent'); vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused:unused@127.0.0.1:1/unused');
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1'); vi.stubEnv('JWT_ACCESS_SECRET', secret);
  app = (await import('../src/app.js')).createApp();
});
beforeEach(() => vi.resetAllMocks());
const token = (role: string) => jwt.sign({ role }, secret, { subject: actorId, expiresIn: '10m' });
describe('facilities review HTTP contract', () => {
  for (const operation of ['verify', 'reject'] as const) {
    const target = operation === 'verify' ? 'VERIFIED' : 'REJECTED';
    const url = '/api/v1/facilities/' + id + '/' + operation;
    it.each(['REVIEWER', 'ADMIN'])(operation + ' forwards version, actor and request ID as %s', async role => {
      service.review.mockResolvedValue({ id, version: 2, verificationStatus: target });
      const response = await request(app).post(url).set('Authorization', 'Bearer ' + token(role))
        .set('X-Request-Id', 'review-contract').send({ version: 1 });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ data: { id, version: 2, verificationStatus: target } });
      expect(service.review).toHaveBeenCalledExactlyOnceWith(id, { version: 1 }, target,
        { actorId, role, requestId: 'review-contract' });
    });
    it(operation + ' rejects missing/invalid auth and EDITOR before validation', async () => {
      expect((await request(app).post(url).send({})).status).toBe(401);
      expect((await request(app).post(url).set('Authorization', 'Bearer invalid').send({})).status).toBe(401);
      expect((await request(app).post(url).set('Authorization', 'Bearer ' + token('EDITOR')).send({})).status).toBe(403);
      expect(service.review).not.toHaveBeenCalled();
    });
    it.each([{}, {version: 0}, {version: -1}, {version: 1.5}, {version: '1'}, {version: null}, {version: 2147483647}, {version: 1, comment: 'not supported'}, {version: 1, deletedAt: null}])
      (operation + ' strictly validates %j', async body => {
        const response = await request(app).post(url).set('Authorization', 'Bearer ' + token('REVIEWER')).send(body);
        expect(response.status).toBe(400); expect(response.body.error.code).toBe('VALIDATION_ERROR');
        expect(service.review).not.toHaveBeenCalled();
      });
    it(operation + ' validates the resource UUID', async () => {
      const response = await request(app).post('/api/v1/facilities/invalid/' + operation)
        .set('Authorization', 'Bearer ' + token('ADMIN')).send({version: 1});
      expect(response.status).toBe(400); expect(service.review).not.toHaveBeenCalled();
    });
    it.each([[404, new NotFoundError()], [409, new AppError(409, 'VERSION_CONFLICT', 'Stale')], [500, new Error('private failure')]] as const)
      (operation + ' preserves the %s error envelope', async (status, error) => {
        service.review.mockRejectedValue(error);
        const response = await request(app).post(url).set('Authorization', 'Bearer ' + token('ADMIN')).send({version: 1});
        expect(response.status).toBe(status); expect(response.body.error.requestId).toBeTruthy();
        expect(JSON.stringify(response.body)).not.toContain('private failure');
      });
  }
});

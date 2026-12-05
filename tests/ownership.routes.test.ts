import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Services are mocked (their own tests cover queries); the real app, routes, optional
// authentication, JWT verification and ownership lookup run. The database is a mock.
const landmarks = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }));
const villages = vi.hoisted(() => ({ list: vi.fn(), getByIdOrSlug: vi.fn() }));
const population = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }));
const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  landmark: { findMany: vi.fn() },
  village: { findMany: vi.fn() },
  villageName: { findMany: vi.fn() },
  populationRecord: { findMany: vi.fn() },
}));
vi.mock('../src/modules/landmarks/landmarks.service.js', () => ({ landmarkService: landmarks }));
vi.mock('../src/modules/villages/villages.service.js', () => ({ villageService: villages }));
vi.mock('../src/modules/population/population.service.js', () => ({ populationService: population }));
vi.mock('../src/shared/db.js', () => ({ prisma: db }));
vi.mock('../src/shared/cache.js', () => ({ redis: {} }));

const SECRET = 'test-secret-with-at-least-32-characters';
const OWNER = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';
const villageId = '11111111-1111-4111-8111-111111111111';
const mine = '22222222-2222-4222-8222-222222222222';
const theirs = '55555555-5555-4555-8555-555555555555';
const row = (id: string) => ({ id, villageId, nameAr: 'معلم', nameEn: null, landmarkType: 'OTHER', description: null, latitude: null, longitude: null,
  sourceId: null, verificationStatus: 'PENDING', version: 1, createdAt: '2026-10-10T00:00:00.000Z', updatedAt: '2026-10-10T00:00:00.000Z' });
const meta = { page: 1, limit: 20, total: 2, totalPages: 1, hasNextPage: false, hasPrevPage: false };
const token = (sub: string, role = 'EDITOR', options: jwt.SignOptions = {}, secret = SECRET) =>
  jwt.sign({ sub, role }, secret, { algorithm: 'HS256', expiresIn: '15m', ...options });
const bearer = (value: string) => ({ Authorization: `Bearer ${value}` });
let app: Express;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('LOG_LEVEL', 'silent');
  vi.stubEnv('DATABASE_URL', 'postgresql://user:pass@localhost:5432/db');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('JWT_ACCESS_SECRET', SECRET);
  vi.stubEnv('CORS_ORIGINS', 'http://localhost:5173');
  app = (await import('../src/app.js')).createApp();
});

beforeEach(() => {
  vi.resetAllMocks();
  landmarks.list.mockResolvedValue({ items: [row(mine), row(theirs)], meta });
  landmarks.getById.mockResolvedValue(row(mine));
  db.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    ({ [OWNER]: { id: OWNER, role: 'EDITOR', isActive: true }, [OTHER]: { id: OTHER, role: 'REVIEWER', isActive: true } })[where.id] ?? null);
  // Only records created by OWNER are "owned"; the query must be scoped to the viewer.
  db.landmark.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] }; createdById: string } }) =>
    where.createdById === OWNER ? where.id.in.filter(id => id === mine).map(id => ({ id })) : []);
});

const listPath = `/api/v1/villages/${villageId}/landmarks`;

describe('anonymous and invalid credentials: public reads unchanged', () => {
  it('guest body is exactly the service output, with Vary but no private cache directive', async () => {
    const res = await request(app).get(listPath).set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [row(mine), row(theirs)], meta });
    expect(res.headers['cache-control']).toBeUndefined();
    expect(res.headers.vary).toMatch(/Origin/);
    expect(res.headers.vary).toMatch(/Authorization/);
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(db.landmark.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed scheme', { Authorization: 'Token abc' }],
    ['empty bearer', { Authorization: 'Bearer ' }],
    ['garbage token', bearer('not.a.jwt')],
    ['expired token', bearer(token(OWNER, 'EDITOR', { expiresIn: -10 }))],
    ['wrong signature', bearer(token(OWNER, 'EDITOR', {}, 'another-secret-with-at-least-32-characters'))],
    ['unsigned token', bearer(jwt.sign({ sub: OWNER, role: 'EDITOR' }, '', { algorithm: 'none' } as jwt.SignOptions))],
    ['unknown role claim', bearer(token(OWNER, 'SUPERUSER'))],
  ])('%s: still 200 with the guest body, never personalised', async (_name, headers) => {
    const res = await request(app).get(listPath).set(headers);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [row(mine), row(theirs)], meta });
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(db.landmark.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['deleted account', null],
    ['inactive account', { id: OWNER, role: 'EDITOR', isActive: false }],
  ])('%s with an unexpired token gets no ownership data', async (_name, user) => {
    db.user.findUnique.mockResolvedValue(user);
    const res = await request(app).get(listPath).set(bearer(token(OWNER)));
    expect(res.status).toBe(200);
    expect(res.body.data.every((item: object) => !('isOwn' in item))).toBe(true);
    expect(db.landmark.findMany).not.toHaveBeenCalled();
  });

  it('a database failure during the account check is an error, not an anonymous read', async () => {
    db.user.findUnique.mockRejectedValue(new Error('connection lost'));
    const res = await request(app).get(listPath).set(bearer(token(OWNER)));
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('connection lost');
  });
});

describe('authenticated reads add isOwn only', () => {
  it('owner sees isOwn true on own record and false on others; private, no-store; no creator ids', async () => {
    const res = await request(app).get(listPath).set(bearer(token(OWNER))).set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ ...row(mine), isOwn: true }, { ...row(theirs), isOwn: false }]);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers.vary).toMatch(/Origin/);
    expect(res.headers.vary).toMatch(/Authorization/);
    expect(JSON.stringify(res.body)).not.toMatch(/createdById|createdBy|email|33333333-3333/);
    expect(db.landmark.findMany).toHaveBeenCalledWith({ where: { id: { in: [mine, theirs] }, createdById: OWNER }, select: { id: true } });
  });

  it('another user (reviewer) sees isOwn false everywhere; the same URL never mixes users', async () => {
    const owner = await request(app).get(`/api/v1/landmarks/${mine}`).set(bearer(token(OWNER)));
    const other = await request(app).get(`/api/v1/landmarks/${mine}`).set(bearer(token(OTHER, 'REVIEWER')));
    const guest = await request(app).get(`/api/v1/landmarks/${mine}`);
    expect(owner.body.data.isOwn).toBe(true);
    expect(other.body.data.isOwn).toBe(false);
    expect(guest.body.data).toEqual(row(mine));
  });

  it('role comes from the current account, and optional auth grants no write access', async () => {
    const res = await request(app).patch(`/api/v1/landmarks/${mine}`).send({ version: 1, nameAr: 'x' });
    expect(res.status).toBe(401);
  });
});

describe('createdByMe=true', () => {
  it.each([
    ['guest', {}],
    ['invalid token', bearer('not.a.jwt')],
    ['expired token', bearer(token(OWNER, 'EDITOR', { expiresIn: -10 }))],
  ])('%s is rejected with 401 instead of returning public results', async (_name, headers) => {
    const res = await request(app).get(listPath).query({ createdByMe: 'true' }).set(headers);
    expect(res.status).toBe(401);
    expect(landmarks.list).not.toHaveBeenCalled();
  });

  it('inactive account is rejected', async () => {
    db.user.findUnique.mockResolvedValue({ id: OWNER, role: 'EDITOR', isActive: false });
    const res = await request(app).get(listPath).query({ createdByMe: 'true' }).set(bearer(token(OWNER)));
    expect(res.status).toBe(401);
  });

  it('passes only the verified viewer id to the service; createdByMe=false behaves as before', async () => {
    await request(app).get(listPath).query({ createdByMe: 'true', page: '2', verificationStatus: 'PENDING' }).set(bearer(token(OWNER)));
    expect(landmarks.list).toHaveBeenCalledWith(villageId, { createdByMe: true, page: 2, verificationStatus: 'PENDING' }, OWNER);
    await request(app).get(listPath).query({ createdByMe: 'false' }).set(bearer(token(OWNER)));
    expect(landmarks.list).toHaveBeenLastCalledWith(villageId, { createdByMe: false });
  });

  it('rejects any value other than true/false and ignores client-supplied creator ids', async () => {
    expect((await request(app).get(listPath).query({ createdByMe: 'yes' }).set(bearer(token(OWNER)))).status).toBe(400);
    await request(app).get(listPath).query({ createdById: OTHER }).set(bearer(token(OWNER)));
    expect(landmarks.list).toHaveBeenLastCalledWith(villageId, {});
  });

  it('population keeps its preferred/includeAll query and receives the owner id', async () => {
    population.list.mockResolvedValue({ items: [], meta: { ...meta, total: 0 } });
    await request(app).get(`/api/v1/villages/${villageId}/population-records`).query({ createdByMe: 'true', includeAll: 'true' }).set(bearer(token(OWNER)));
    expect(population.list).toHaveBeenCalledWith(villageId, { createdByMe: true, includeAll: true }, OWNER);
  });
});

describe('village detail: village and alternate names', () => {
  const name = (id: string) => ({ id, name: 'Bayta', language: 'en', nameType: 'TRANSLITERATION', periodFrom: null, periodTo: null, verificationStatus: 'PENDING', version: 2, source: null });
  beforeEach(() => {
    villages.getByIdOrSlug.mockResolvedValue({ id: villageId, slug: 'beita', nameAr: 'بيتا', names: [name(mine), name(theirs)] });
    db.village.findMany.mockResolvedValue([]);
    db.villageName.findMany.mockImplementation(async ({ where }: { where: { createdById: string } }) => where.createdById === OWNER ? [{ id: mine }] : []);
  });

  it('marks owned names for the viewer, keeps version and status, and leaves guests unchanged', async () => {
    const res = await request(app).get('/api/v1/villages/beita').set(bearer(token(OWNER)));
    expect(res.body.data.isOwn).toBe(false);
    expect(res.body.data.names).toEqual([{ ...name(mine), isOwn: true }, { ...name(theirs), isOwn: false }]);
    const guest = await request(app).get('/api/v1/villages/beita');
    expect(guest.body.data.names).toEqual([name(mine), name(theirs)]);
    expect('isOwn' in guest.body.data).toBe(false);
  });
});

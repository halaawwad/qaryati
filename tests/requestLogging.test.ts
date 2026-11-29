import { Writable } from 'node:stream';
import { pino } from 'pino';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// A real pino logger that writes into memory, so the test sees exactly what the request logger prints.
const captured = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../src/shared/logger.js', () => ({
  logger: pino(
    { level: 'info' },
    new Writable({
      write(chunk, _encoding, done) {
        captured.lines.push(String(chunk));
        done();
      },
    }),
  ),
}));
vi.mock('../src/shared/db.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([1]) } }));
vi.mock('../src/shared/cache.js', () => ({ redis: { ping: vi.fn().mockResolvedValue('PONG') } }));

let createApp: typeof import('../src/app.js').createApp;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgresql://user:pass@localhost:5432/db');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('JWT_ACCESS_SECRET', 'test-secret-with-at-least-32-characters');
  vi.stubEnv('RATE_LIMIT_ENABLED', 'false');
  createApp = (await import('../src/app.js')).createApp;
});

beforeEach(() => {
  captured.lines.length = 0;
});

describe('request logging', () => {
  it('redacts the Authorization and Cookie headers', async () => {
    await request(createApp())
      .get('/api/v1/health')
      .set('Authorization', 'Bearer secret-access-token')
      .set('Cookie', 'session=secret-session-cookie');

    const output = captured.lines.join('');
    expect(output).toContain('"request completed"');
    expect(output).not.toContain('secret-access-token');
    expect(output).not.toContain('secret-session-cookie');

    const entry = JSON.parse(captured.lines.find((line) => line.includes('request completed')) ?? '{}');
    expect(entry.req.headers.authorization).toBe('[Redacted]');
    expect(entry.req.headers.cookie).toBe('[Redacted]');
  });

  it('keeps ordinary headers and the request ID readable', async () => {
    const response = await request(createApp()).get('/api/v1/health').set('X-Request-Id', 'log-check-1');

    const entry = JSON.parse(captured.lines.find((line) => line.includes('request completed')) ?? '{}');
    expect(response.headers['x-request-id']).toBe('log-check-1');
    expect(entry.req.id).toBe('log-check-1');
    expect(entry.req.headers['x-request-id']).toBe('log-check-1');
  });
});

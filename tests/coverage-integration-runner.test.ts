import { describe, expect, it, vi } from 'vitest';
import { validateCoverageTarget } from '../scripts/coverage-integration-safety.mjs';
import { provisionCoverage } from '../scripts/coverage-integration-provisioning.mjs';
import { checkInventory, suites } from '../scripts/integration-manifest.mjs';

const token = 'a1'.repeat(12);
const name = `coverage_it_${token}`;
const password = 'b2'.repeat(24);
const environment = () => ({ QARYATI_COVERAGE_RUN: token,
  DATABASE_URL: `postgresql://${name}:${password}@127.0.0.1:56001/${name}`,
  REDIS_URL: 'redis://127.0.0.1:56002/0' });

describe('Coverage runner target contract', () => {
  it('registers the actual suite exactly once without losing the other mappings', () => {
    expect(suites.filter(suite => suite.target === 'coverage' || suite.file === 'coverage.postgres.integration.ts'))
      .toEqual([{ file: 'coverage.postgres.integration.ts', target: 'coverage' }]);
    expect(() => checkInventory(process.cwd())).not.toThrow();
    expect(() => checkInventory(process.cwd(), suites.filter(suite => suite.target !== 'coverage'))).toThrow();
    expect(() => checkInventory(process.cwd(), [...suites, { file: 'coverage.postgres.integration.ts', target: 'coverage' }])).toThrow();
  });
  it('accepts the generated disposable identities and distinct ports', () => {
    expect(validateCoverageTarget(environment())).toEqual({ token, name });
  });
  it.each(['', 'a'.repeat(23), 'a'.repeat(25), 'A'.repeat(24), 'g'.repeat(24), "';DROP SCHEMA public;--"])
    ('rejects invalid token %s before invoking any infrastructure operation', async invalid => {
      const ops = { verifyHost: vi.fn(), sql: vi.fn(), redis: vi.fn() };
      await expect(provisionCoverage({ ...environment(), QARYATI_COVERAGE_RUN: invalid }, ops)).rejects.toThrow();
      for (const operation of Object.values(ops)) expect(operation).not.toHaveBeenCalled();
    });
  it.each([
    ['DATABASE_URL', 'protocol', 'postgres:'], ['DATABASE_URL', 'hostname', 'localhost'],
    ['DATABASE_URL', 'hostname', '192.0.2.1'], ['DATABASE_URL', 'username', 'other'],
    ['DATABASE_URL', 'pathname', '/other'], ['DATABASE_URL', 'password', 'short'],
    ['DATABASE_URL', 'password', 'B'.repeat(48)], ['DATABASE_URL', 'password', 'g'.repeat(48)],
    ['DATABASE_URL', 'port', '1024'], ['DATABASE_URL', 'port', ''],
    ['DATABASE_URL', 'search', '?schema=public'], ['DATABASE_URL', 'hash', '#fragment'],
    ['REDIS_URL', 'protocol', 'rediss:'], ['REDIS_URL', 'hostname', 'localhost'],
    ['REDIS_URL', 'hostname', '192.0.2.1'], ['REDIS_URL', 'port', '56001'],
    ['REDIS_URL', 'port', '1024'], ['REDIS_URL', 'port', ''],
    ['REDIS_URL', 'pathname', '/1'], ['REDIS_URL', 'username', 'user'],
    ['REDIS_URL', 'password', 'secret'], ['REDIS_URL', 'search', '?x=1'], ['REDIS_URL', 'hash', '#fragment'],
  ])('rejects %s with %s=%s', (key, field, value) => {
    const env = environment();
    const url = new URL(env[key as 'DATABASE_URL' | 'REDIS_URL']);
    Reflect.set(url, field, value);
    expect(() => validateCoverageTarget({ ...env, [key]: url.href })).toThrow();
  });
  it.each(['0', '65536', 'not-a-port'])('rejects invalid port %s', port => {
    const env = environment();
    expect(() => validateCoverageTarget({ ...env, DATABASE_URL: env.DATABASE_URL.replace(':56001/', `:${port}/`) })).toThrow();
    expect(() => validateCoverageTarget({ ...env, REDIS_URL: env.REDIS_URL.replace(':56002/', `:${port}/`) })).toThrow();
  });
});

function operations() {
  const calls: string[] = [];
  const verifyHost = vi.fn(async (statement: string) => { calls.push('host');
    expect(statement).toContain(`current_database() <> '${name}' OR current_user <> '${name}'`);
    expect(statement).toContain('RAISE EXCEPTION');
  });
  const sql = vi.fn(async (statement: string) => {
    calls.push(statement);
    if (statement.includes('FROM pg_class')) return '0';
    if (statement.includes('SELECT shobj_description')) return token;
    if (statement.includes('FROM coverage_guard.marker')) return `1:${token}`;
    return '';
  });
  const redis = vi.fn(async (command: string, key: string, value?: string) => {
    calls.push(command);
    expect(key).toBe('coverage-integration-guard');
    if (command === 'SET') { expect(value).toBe(token); return 'OK'; }
    return token;
  });
  return { calls, verifyHost, sql, redis };
}

describe('Coverage pre-migration provisioning', () => {
  it('checks the host and empty catalog before writing and verifies all three markers', async () => {
    const ops = operations(); const migrate = vi.fn();
    await provisionCoverage(environment(), ops).then(migrate);
    expect(ops.calls[0]).toBe('host');
    expect(ops.calls[1]).toContain("c.relkind IN ('r','p','v','m','S')");
    expect(ops.calls[2]).toBe(`COMMENT ON DATABASE ${name} IS '${token}';`);
    expect(ops.calls[3]).toBe(`CREATE SCHEMA coverage_guard; CREATE TABLE coverage_guard.marker (token text NOT NULL); INSERT INTO coverage_guard.marker (token) VALUES ('${token}');`);
    expect(ops.sql).toHaveBeenCalledTimes(5);
    expect(ops.redis).toHaveBeenNthCalledWith(1, 'SET', 'coverage-integration-guard', token);
    expect(ops.redis).toHaveBeenNthCalledWith(2, 'GET', 'coverage-integration-guard');
    expect(migrate).toHaveBeenCalledTimes(1);
  });
  it('blocks all writes and migrations on host authentication/identity failure', async () => {
    const ops = operations(); const migrate = vi.fn();
    ops.verifyHost.mockRejectedValue(new Error('identity mismatch'));
    await expect(provisionCoverage(environment(), ops).then(migrate)).rejects.toThrow('identity mismatch');
    expect(ops.sql).not.toHaveBeenCalled(); expect(ops.redis).not.toHaveBeenCalled(); expect(migrate).not.toHaveBeenCalled();
  });
  it.each(['1', '5', '', 'invalid'])('rejects nonempty or malformed catalog count %s before writing', async count => {
    const ops = operations(); const migrate = vi.fn(); ops.sql.mockResolvedValueOnce(count);
    await expect(provisionCoverage(environment(), ops).then(migrate)).rejects.toThrow('not empty');
    expect(ops.sql).toHaveBeenCalledTimes(1); expect(ops.redis).not.toHaveBeenCalled(); expect(migrate).not.toHaveBeenCalled();
  });
  it.each([1, 2, 3, 4, 5])('blocks migrations if SQL operation %i fails', async failure => {
    const ops = operations(); const migrate = vi.fn(); const original = ops.sql.getMockImplementation()!;
    let index = 0;
    ops.sql.mockImplementation(async statement => { if (++index === failure) throw new Error('SQL failed'); return original(statement); });
    await expect(provisionCoverage(environment(), ops).then(migrate)).rejects.toThrow('SQL failed');
    expect(ops.redis).not.toHaveBeenCalled(); expect(migrate).not.toHaveBeenCalled();
  });
  it.each(['comment', 'missing row', 'extra row', 'wrong token', 'redis set', 'redis get'])
    ('blocks migrations for %s mismatch', async failure => {
      const ops = operations(); const migrate = vi.fn(); const original = ops.sql.getMockImplementation()!;
      ops.sql.mockImplementation(async statement => {
        if (failure === 'comment' && statement.includes('SELECT shobj_description')) return 'wrong';
        if (statement.includes('FROM coverage_guard.marker')) {
          if (failure === 'missing row') return '';
          if (failure === 'extra row') return `2:${token}`;
          if (failure === 'wrong token') return '1:other';
        }
        return original(statement);
      });
      if (failure === 'redis set') ops.redis.mockResolvedValueOnce('ERR');
      if (failure === 'redis get') ops.redis.mockResolvedValueOnce('OK').mockResolvedValueOnce('wrong');
      await expect(provisionCoverage(environment(), ops).then(migrate)).rejects.toThrow('mismatch');
      expect(migrate).not.toHaveBeenCalled();
    });
  it('propagates Redis transport failure before migrations', async () => {
    const ops = operations(); const migrate = vi.fn(); ops.redis.mockRejectedValue(new Error('Redis failed'));
    await expect(provisionCoverage(environment(), ops).then(migrate)).rejects.toThrow('Redis failed');
    expect(migrate).not.toHaveBeenCalled();
  });
});

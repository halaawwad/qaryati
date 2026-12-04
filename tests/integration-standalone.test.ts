import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { probePostgres, waitForServices, standaloneProcesses, cleanProcessEnv, deployMigrations } from '../scripts/integration-standalone.mjs';

const options = { pg: 'owned-pg', cache: 'owned-redis', username: 'test_user', database: 'test_db', password: 'generated', interrupted: () => false };
const response = async (args: string[]) => {
  const last = args.at(-1);
  if (last === 'SELECT 1') return '1';
  if (last === 'PING') return 'PONG';
  if (last?.includes('current_database')) return 'test_db:test_user';
  if (last?.includes('count(*)')) return '0';
  return '';
};
afterEach(() => vi.restoreAllMocks());
describe('standalone readiness', () => {
  it('rejects a socket-only initialization server and never proceeds to SQL', async () => {
    const execute = vi.fn(async (args: string[]) => {
      expect(args).toContain('pg_isready'); expect(args.slice(3, 7)).toEqual(['-h', '127.0.0.1', '-p', '5432']);
      throw new Error('TCP unavailable during init');
    });
    await expect(probePostgres(execute, 'pg', 'user', 'db', 'secret')).rejects.toThrow('TCP unavailable');
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it('requires authenticated SQL after TCP readiness with bounded probes', async () => {
    const execute = vi.fn(response);
    await probePostgres(execute, 'pg', 'user', 'db', 'secret');
    const [args, timeout] = execute.mock.calls[1]! as unknown as [string[], number];
    expect(args).toEqual(expect.arrayContaining(['PGPASSWORD=secret', 'PGCONNECT_TIMEOUT=2', '-w', '-X', '-h', '127.0.0.1', 'ON_ERROR_STOP=1', 'SELECT 1']));
    expect(timeout).toBe(3000);
  });
  it('rejects failed SQL authentication despite a ready TCP listener', async () => {
    await expect(probePostgres(async (args: string[]) => {
      if (args.includes('psql')) throw new Error('authentication failed'); return '';
    }, 'pg', 'user', 'db', 'secret')).rejects.toThrow('authentication failed');
  });
  it('rejects incorrect authenticated SQL result', async () => {
    await expect(probePostgres(async () => '0', 'pg', 'user', 'db', 'secret')).rejects.toThrow('Authenticated SQL');
  });
  it('requires Redis PONG, correct identity and empty schema before returning SQL', async () => {
    const execute = vi.fn(response);
    expect(await waitForServices({ ...options, execute })).toBeTypeOf('function');
    expect(execute.mock.calls.some(([args]) => args.at(-1) === 'PING')).toBe(true);
  });
  it.each(['identity', 'schema'])('rejects incorrect %s', async mode => {
    await expect(waitForServices({ ...options, execute: async (args: string[]) => {
      if (mode === 'identity' && args.at(-1)?.includes('current_database')) return 'foreign:user';
      if (mode === 'schema' && args.at(-1)?.includes('count(*)')) return '1';
      return response(args);
    } })).rejects.toThrow(mode === 'identity' ? 'identity mismatch' : 'not empty');
  });
  it('stops readiness retries after interruption, including wrong Redis replies', async () => {
    let interrupted = false;
    await expect(waitForServices({ ...options, interrupted: () => interrupted, execute: async (args: string[]) => {
      if (args.at(-1) === 'PING') { interrupted = true; return 'LOADING'; } return response(args);
    } })).rejects.toThrow('Interrupted');
  });
});
describe('standalone process wrapper', () => {
  it('runs successful commands and preserves nonzero failures', async () => {
    const lifecycle = standaloneProcesses(process.cwd());
    try {
      await expect(lifecycle.run(process.execPath, ['-e', 'console.log("ok")'])).resolves.toBe('ok');
      await expect(lifecycle.run(process.execPath, ['-e', 'process.exit(23)'])).rejects.toThrow('exit 23');
    } finally { lifecycle.dispose(); }
  });
  it.each(['SIGINT', 'SIGTERM'] as const)('fails closed on %s and still permits cleanup, removes handlers', async signal => {
    const initial = process.listenerCount(signal), exitCode = process.exitCode;
    const lifecycle = standaloneProcesses(process.cwd());
    try {
      process.emit(signal);
      expect(lifecycle.interrupted).toBe(true); expect(process.exitCode).toBe(1);
      await expect(lifecycle.run(process.execPath, ['-e', 'process.exit(0)'])).rejects.toThrow('Interrupted');
      lifecycle.beginCleanup();
      await expect(lifecycle.run(process.execPath, ['-e', 'console.log("cleanup")'])).resolves.toBe('cleanup');
    } finally { lifecycle.dispose(); process.exitCode = exitCode; }
    expect(process.listenerCount(signal)).toBe(initial);
  });
  it('does not inherit application configuration or NODE_OPTIONS', () => {
    expect(Object.keys(cleanProcessEnv()).every(key => /^(path|systemroot|windir|temp|tmp|home|userprofile|appdata|localappdata|comspec)$/i.test(key))).toBe(true);
  });
  it('removes private migration inputs after failure and preserves the failure', async () => {
    let directory = '';
    await expect(deployMigrations(async (_command: string, _args: string[], options: { workdir: string }) => {
      directory = options.workdir;
      expect(existsSync(directory + '/schema.prisma')).toBe(true);
      expect(existsSync(directory + '/.env')).toBe(false);
      throw new Error('migration fixture failure');
    }, process.cwd(), {})).rejects.toThrow('migration fixture failure');
    expect(existsSync(directory)).toBe(false);
  });
  it.each(['economy','events','facilities','heritage','landmarks','statistics','growth','coverage','geo'])('%s preserves owned cleanup and uses shared lifecycle/readiness', module => {
    const source = readFileSync(`scripts/test-${module}-integration.mjs`, 'utf8');
    for (const required of ['standaloneProcesses', 'waitForServices', 'lifecycle.beginCleanup()', 'lifecycle.dispose()', '--label', 'Config.Labels', "'rm', '-f', '-v'"]) expect(source).toContain(required);
    expect(source).not.toContain('child.kill()'); expect(source).not.toContain('execFileSync');
  });
});

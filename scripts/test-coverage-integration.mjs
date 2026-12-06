import { standaloneProcesses, waitForServices, deployMigrations } from './integration-standalone.mjs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateCoverageTarget } from './coverage-integration-safety.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const token = randomBytes(12).toString('hex');
const name = `coverage_it_${token}`;
const password = randomBytes(24).toString('hex');
const label = `qaryati.coverage-integration=${token}`;
const owned = [];
const lifecycle = standaloneProcesses(cwd, [password, token]);
const run = lifecycle.run;
const docker = (...args) => run(process.env.QARYATI_DOCKER || 'docker', args);

async function start(suffix, image, args) {
  const id = `${name}_${suffix}`;
  owned.push(id);
  await docker('create', '--name', id, '--label', label, ...args, image);
  await docker('start', id);
  return id;
}
async function port(id, internal) {
  const info = JSON.parse(await docker('inspect', id))[0];
  const bindings = info.NetworkSettings.Ports[`${internal}/tcp`];
  if (info.Config.Labels['qaryati.coverage-integration'] !== token || bindings?.length !== 1 ||
      bindings[0].HostIp !== '127.0.0.1') throw new Error('Disposable container identity/binding mismatch');
  return bindings[0].HostPort;
}
try {
  console.log('Starting isolated PostgreSQL 16 and Redis 7 for Coverage.');
  await docker('info', '--format', '{{.ServerVersion}}');
  const pg = await start('postgres', 'postgres:16', ['-p', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data',
    '-e', `POSTGRES_DB=${name}`, '-e', `POSTGRES_USER=${name}`, '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256']);
  const cache = await start('redis', 'redis:7', ['-p', '127.0.0.1::6379', '--tmpfs', '/data']);
  const dbPort = await port(pg, 5432);
  const cachePort = await port(cache, 6379);
  const sql = await waitForServices({
    execute: (args, timeout) => run(process.env.QARYATI_DOCKER || 'docker', args, { timeout }),
    pg, cache: cache, username: name, database: name, password, interrupted: () => lifecycle.interrupted,
  });
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(path|systemroot|windir|temp|tmp|home|userprofile|appdata|localappdata|comspec)$/i.test(key)));
  Object.assign(env, {
    DATABASE_URL: `postgresql://${name}:${password}@127.0.0.1:${dbPort}/${name}`,
    REDIS_URL: `redis://127.0.0.1:${cachePort}/0`, QARYATI_COVERAGE_RUN: token,
    NODE_ENV: 'production', LOG_LEVEL: 'silent', JWT_ACCESS_SECRET: randomBytes(48).toString('hex'),
    RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_MAX: '10000', TRUST_PROXY: 'false', GEO_ENABLED: 'false',
  });
  validateCoverageTarget(env);
  // Authenticate over the same loopback TCP connection that migrations and tests use.
  await run(process.execPath, ['--input-type=module', '-e', `
    import { PrismaClient } from '@prisma/client';
    const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
    try {
      const rows = await db.$queryRawUnsafe('SELECT current_database() AS database, current_user AS username');
      if (rows.length !== 1 || rows[0].database !== '${name}' || rows[0].username !== '${name}') throw new Error('Authenticated database identity mismatch');
    } finally { await db.$disconnect(); }
  `], { env, timeout: 15000 });
  await sql(`COMMENT ON DATABASE ${name} IS '${token}';`);
  await docker('exec', cache, 'redis-cli', 'SET', 'coverage-integration-guard', token);
  const publicObjects = await sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S')");
  if (publicObjects !== '0') throw new Error('Public schema is not empty');
  await sql(`CREATE SCHEMA coverage_guard; CREATE TABLE coverage_guard.marker (token text NOT NULL); INSERT INTO coverage_guard.marker VALUES ('${token}');`);
  if (lifecycle.interrupted) throw new Error('Interrupted');
  console.log('Applying existing migrations to verified disposable database.');
  await deployMigrations(run, cwd, env);
  await run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.integration.config.ts',
    'tests/integration/coverage.postgres.integration.ts'], { env, visible: true, timeout: 180000 });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  lifecycle.beginCleanup();
  for (const id of owned.reverse()) {
    try {
      if (!await docker('ps', '-aq', '--filter', `name=^/${id}$`)) continue;
      const info = JSON.parse(await docker('inspect', id))[0];
      if (info.Config.Labels['qaryati.coverage-integration'] !== token) throw new Error('Cleanup identity mismatch');
      await docker('rm', '-f', '-v', id);
      console.log(`Removed disposable container ${id}`);
    } catch { console.error(`Cleanup failed for disposable container ${id}`); process.exitCode = 1; }
  }
  lifecycle.dispose();
}

// Creates its own databases. Never uses DATABASE_URL or REDIS_URL from .env/the caller.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { standaloneProcesses, waitForServices, cleanProcessEnv, deployMigrations } from './integration-standalone.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const token = randomBytes(12).toString('hex');
const password = randomBytes(24).toString('hex');
const labelKey = 'qaryati.geo-integration';
const containers = [];
const lifecycle = standaloneProcesses(cwd, [token, password]);
const run = lifecycle.run;
const docker = (...args) => run('docker', args, { timeout: 60000 });
async function start(suffix, image, port, extra = []) {
  const name = `qaryati-geo-test-${token}-${suffix}`;
  containers.push(name); // Register before creation, including interrupted starts.
  await docker('create', '--name', name, '--label', `${labelKey}=${token}`,
    ...extra, '-p', `127.0.0.1::${port}`, image);
  await docker('start', name);
  const info = JSON.parse(await docker('inspect', name))[0];
  const bindings = info.NetworkSettings.Ports[`${port}/tcp`];
  if (info.Config.Labels?.[labelKey] !== token || !info.State.Running ||
      bindings?.length !== 1 || bindings[0].HostIp !== '127.0.0.1') throw new Error('Disposable container identity/binding mismatch');
  return { id: name, address: `127.0.0.1:${bindings[0].HostPort}` };
}
try {
  const pg = await start('postgres', 'postgres:16-alpine', 5432, ['--tmpfs', '/var/lib/postgresql/data',
    '-e', 'POSTGRES_USER=geo_test', '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_DB=qaryati_geo_disposable',
    '-e', 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256']);
  const cache = await start('redis', 'redis:7-alpine', 6379, ['--tmpfs', '/data']);
  await waitForServices({ execute: (args, timeout) => run('docker', args, { timeout }),
    pg: pg.id, cache: cache.id, username: 'geo_test', database: 'qaryati_geo_disposable', password,
    interrupted: () => lifecycle.interrupted });
  const env = { ...cleanProcessEnv(),
    DATABASE_URL: `postgresql://geo_test:${password}@${pg.address}/qaryati_geo_disposable`,
    REDIS_URL: 'redis://' + cache.address + '/0', QARYATI_GEO_DISPOSABLE: '1',
    NODE_ENV: 'test', LOG_LEVEL: 'silent', RATE_LIMIT_ENABLED: 'false',
    JWT_ACCESS_SECRET: randomBytes(48).toString('hex'),
    GEO_ENABLED: 'true', GEO_USER_AGENT: 'QaryatiTest/1.0 (https://qaryati.test/contact)',
    GEO_NOMINATIM_URL: 'https://qaryati-ci.invalid/search',
  };
  await deployMigrations(run, cwd, env, 60000);
  await run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.integration.config.ts',
    'tests/integration/geo.integration.ts'], { env, visible: true, timeout: 180000 });
} catch (error) {
  console.error('Disposable geo integration verification failed:', error.message);
  process.exitCode = 1;
} finally {
  lifecycle.beginCleanup();
  for (const name of containers.reverse()) {
    try {
      if (!await docker('ps', '-aq', '--filter', `name=^/${name}$`)) continue;
      const info = JSON.parse(await docker('inspect', name))[0];
      if (info.Config.Labels?.[labelKey] !== token) throw new Error('Cleanup identity mismatch');
      await docker('rm', '-f', '-v', info.Id);
    } catch (error) { console.error(`Cleanup failed for disposable container ${name}: ${error.message}`); process.exitCode = 1; }
  }
  lifecycle.dispose();
  console.log('Disposable geo container cleanup finished.');
}

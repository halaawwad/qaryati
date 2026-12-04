import { runReportedSuite, redactDiagnostics } from './integration-diagnostics.mjs';
import { runProcess } from './integration-process.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { checkInventory, suites, verifyContainer } from './integration-manifest.mjs';
import { provisionCoverage } from './coverage-integration-provisioning.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const labelKey = 'qaryati.integration-run';
const runToken = randomBytes(12).toString('hex');
const reports = mkdtempSync(join(tmpdir(), 'qaryati-integration-'));
const owned = new Set();
const secrets = new Set();
const results = [];
let active;
let interrupted = false;
function interrupt() { interrupted = true; process.exitCode = 1; active?.abort(); }
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|systemroot|windir|temp|tmp|home|userprofile|appdata|localappdata|comspec)$/i.test(key)));
function redact(text) { return redactDiagnostics(text, [runToken, ...secrets]); }
async function run(command, args, { env = cleanEnv, timeout = 60000, workdir = cwd } = {}) {
  const controller = new AbortController();
  active = controller;
  try { return await runProcess(command, args, { env, cwd: workdir, timeout, signal: controller.signal }); }
  catch (error) { throw new Error(redact(error.message)); }
  finally { if (active === controller) active = undefined; }
}
const docker = (...args) => run('docker', args);
async function inspect(id) { return JSON.parse(await docker('inspect', id))[0]; }
async function start(suffix, image, args) {
  if (interrupted) throw new Error('Interrupted');
  const name = `qaryati-it-${runToken}-${suffix}`;
  // Register before creation, so interruption after creation still permits cleanup by verified label.
  owned.add(name);
  await docker('create', '--name', name, '--label', `${labelKey}=${runToken}`, ...args, image);
  await docker('start', name);
  return name;
}
async function ready(id, args, expected) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (interrupted) throw new Error('Interrupted');
    try {
      const output = await run('docker', ['exec', id, ...args], { timeout: 3000 });
      if (expected !== undefined && output !== expected) throw new Error('Unexpected readiness response');
      return;
    } catch { if (interrupted) throw new Error('Interrupted'); await delay(500); }
  }
  throw new Error(`Readiness timed out: ${id}\n${redact(await docker('logs', '--tail', '40', id))}`);
}
async function cleanup() {
  const errors = [];
  for (const name of [...owned].reverse()) {
    try {
      const id = await docker('ps', '-aq', '--filter', `name=^/${name}$`);
      if (id) {
        const info = await inspect(id);
        if (info.Config.Labels?.[labelKey] !== runToken) throw new Error('Cleanup ownership mismatch');
        await docker('rm', '-f', '-v', info.Id);
        if (await docker('ps', '-aq', '--filter', `name=^/${name}$`)) throw new Error('Container still exists after removal');
      }
      owned.delete(name);
    } catch (error) { errors.push(`${name}: ${error.message}`); }
  }
  if (errors.length) throw new Error(`Cleanup failed:\n${errors.join('\n')}`);
}
async function executeSuite(suite, index) {
  const token = randomBytes(12).toString('hex');
  const password = randomBytes(24).toString('hex');
  const secret = randomBytes(48).toString('hex');
  secrets.add(password); secrets.add(secret); secrets.add(token);
  const legacy = suite.target === 'legacy', geo = suite.target === 'geo';
  const database = legacy ? 'qaryati_local' : geo ? 'qaryati_geo_disposable' : `${suite.target}_it_${token}`;
  const username = geo ? 'geo_test' : database;
  const pg = await start(`${index}-pg`, 'postgres:16', ['-p', legacy ? '127.0.0.1:55433:5432' : '127.0.0.1::5432',
    '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256',
    '-e', `POSTGRES_DB=${database}`, '-e', `POSTGRES_USER=${username}`, '-e', `POSTGRES_PASSWORD=${password}`]);
  const cache = await start(`${index}-redis`, 'redis:7', ['-p', '127.0.0.1::6379', '--tmpfs', '/data']);
  // The image's temporary initialization server listens only on a Unix socket.
  await ready(pg, ['pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', username, '-d', database]);
  await ready(cache, ['redis-cli', '-h', '127.0.0.1', '-p', '6379', '--raw', 'PING'], 'PONG');
  const dbPort = verifyContainer(await inspect(pg), runToken, 5432, '/var/lib/postgresql/data');
  const cachePort = verifyContainer(await inspect(cache), runToken, 6379, '/data');
  if (legacy && dbPort !== '55433') throw new Error('Legacy port mismatch');
  const sqlArgs = ['-e', `PGPASSWORD=${password}`, '-e', 'PGCONNECT_TIMEOUT=2', pg,
    'psql', '-X', '-w', '-h', '127.0.0.1', '-p', '5432', '-U', username, '-d', database,
    '-v', 'ON_ERROR_STOP=1', '-Atc'];
  // pg_isready alone does not authenticate. Require SQL over TCP as well.
  const sql = statement => docker('exec', ...sqlArgs, statement);
  if (await sql('SELECT 1') !== '1') throw new Error('Authenticated SQL readiness failed');
  if (await sql("SELECT current_database() || ':' || current_user") !== `${database}:${username}`) throw new Error('Database identity mismatch');
  if (await sql("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'") !== '0') throw new Error('Disposable database is not empty');
  const marker = randomUUID();
  secrets.add(marker);
  const env = { ...cleanEnv, DATABASE_URL: `postgresql://${username}:${password}@127.0.0.1:${dbPort}/${database}`,
    REDIS_URL: `redis://127.0.0.1:${cachePort}/0`, NODE_ENV: 'production', LOG_LEVEL: 'silent',
    JWT_ACCESS_SECRET: secret, RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_MAX: '10000', TRUST_PROXY: 'false',
    GEO_ENABLED: 'false', GEO_NOMINATIM_URL: 'https://qaryati-ci.invalid/search', CI: 'true' };
  if (legacy) {
    env.QARYATI_POSTGRES_INTEGRATION = '1'; env.QARYATI_DISPOSABLE_MARKER = marker;
    await sql(`CREATE SCHEMA qaryati_test_safety; CREATE TABLE qaryati_test_safety.disposable_instance (marker uuid NOT NULL); INSERT INTO qaryati_test_safety.disposable_instance VALUES ('${marker}');`);
  } else if (geo) {
    // Only the mocked provider is enabled inside this test child, never live enrichment.
    Object.assign(env, { QARYATI_GEO_DISPOSABLE: '1', NODE_ENV: 'test', RATE_LIMIT_ENABLED: 'false',
      GEO_ENABLED: 'true', GEO_USER_AGENT: 'QaryatiTest/1.0 (https://qaryati.test/contact)' });
  } else if (suite.target === 'coverage') {
    env.QARYATI_COVERAGE_RUN = token;
    await provisionCoverage(env, {
      verifyHost: async statement => {
        const guardPath = join(reports, 'coverage-identity.sql');
        writeFileSync(guardPath, statement);
        // Use Prisma's existing CLI from the private cwd: no application .env or
        // application client import. SQL raises on identity mismatch. CLI exit
        // closes its connection; the shared process-tree timeout also bounds failure.
        await run(process.execPath, [join(cwd, 'node_modules/prisma/build/index.js'),
          'db', 'execute', '--url', env.DATABASE_URL, '--file', guardPath],
        { env, timeout: 15000, workdir: reports });
      },
      sql,
      redis: (...args) => docker('exec', cache, 'redis-cli', '--raw', ...args),
    });
  } else {
    env[`QARYATI_${suite.target.toUpperCase()}_RUN`] = token;
    const validators = await import(`./${suite.target}-integration-safety.mjs`);
    Object.values(validators)[0](env);
    await sql(`COMMENT ON DATABASE ${database} IS '${token}';`);
    await docker('exec', cache, 'redis-cli', 'SET', `${suite.target}-integration-guard`, token);
  }
  if (interrupted) throw new Error('Interrupted');
  // Prisma discovers .env relative to its cwd/schema. Use only unchanged migration
  // inputs in our private temporary directory, so application .env is never loaded.
  await run(process.execPath, [join(cwd, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy',
    '--schema', join(reports, 'schema.prisma')], { env, timeout: 120000, workdir: reports });
  if (interrupted) throw new Error('Interrupted');
  const reportPath = join(reports, `${index}.json`);
  return runReportedSuite({ reportPath, file: suite.file, root: cwd, redact,
    execute: () => run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.integration.config.ts',
      `tests/integration/${suite.file}`, '--reporter=json', `--outputFile=${reportPath}`], { env, timeout: 240000 }),
  });
}

try {
  checkInventory(cwd);
  if (process.argv.length > 2) throw new Error('This runner accepts no filters: every integration suite is mandatory');
  copyFileSync(join(cwd, 'prisma/schema.prisma'), join(reports, 'schema.prisma'));
  cpSync(join(cwd, 'prisma/migrations'), join(reports, 'migrations'), { recursive: true });
  console.log(`Running ${suites.length} mandatory suites, with fresh PostgreSQL 16 / Redis 7 per suite.`);
  await docker('info', '--format', '{{.ServerVersion}}');
  for (const [index, suite] of suites.entries()) {
    if (interrupted) throw new Error('Interrupted');
    console.log(`[${index + 1}/${suites.length}] ${suite.file}`);
    try {
      const result = await executeSuite(suite, index);
      results.push(result);
      console.log(JSON.stringify(result));
    } catch (error) {
      // Publish before cleanup: even a cleanup failure must not hide suite diagnostics.
      console.error(redact(error.message));
      throw error;
    } finally { await cleanup(); }
  }
  if (interrupted || results.length !== suites.length) throw new Error('Incomplete integration run');
} catch (error) {
  console.error(redact(error.message));
  process.exitCode = 1;
} finally {
  try { await cleanup(); } catch (error) { console.error(redact(error.message)); process.exitCode = 1; }
  // Unique OS-temporary directory, created by this process; never a caller-supplied path.
  // Windows can briefly retain file handles after process-tree termination.
  // Retries are bounded; persistent filesystem cleanup errors still fail the run.
  try { rmSync(reports, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  catch (error) { console.error(`Temporary cleanup failed: ${redact(error.message)}`); process.exitCode = 1; }
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
if (!process.exitCode && !interrupted && results.length === suites.length) {
  console.log(`PASS: ${results.length} suites, ${results.reduce((sum, r) => sum + r.passed, 0)} tests; zero failures/skips. All owned containers and temporary reports removed.`);
}

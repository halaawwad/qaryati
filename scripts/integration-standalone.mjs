import { setTimeout as delay } from 'node:timers/promises';
import { runProcess } from './integration-process.mjs';
import { redactDiagnostics } from './integration-diagnostics.mjs';
import { copyFileSync, cpSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Same private Prisma input strategy as the central runner: never discover .env.
export async function deployMigrations(run, cwd, env, timeout = 120000) {
  const directory = mkdtempSync(join(tmpdir(), 'qaryati-standalone-'));
  let failure;
  try {
    copyFileSync(join(cwd, 'prisma/schema.prisma'), join(directory, 'schema.prisma'));
    cpSync(join(cwd, 'prisma/migrations'), join(directory, 'migrations'), { recursive: true });
    await run(process.execPath, [join(cwd, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy',
      '--schema', join(directory, 'schema.prisma')], { env, workdir: directory, timeout });
  } catch (error) { failure = error; }
  try {
    // Yield to pending Windows handle-close callbacks while bounded deletion retries run.
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    throw new Error(`${failure ? `${failure.message}\n` : ''}Temporary cleanup failed: ${error.message}`);
  }
  if (failure) throw failure;
}

export const cleanProcessEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|systemroot|windir|temp|tmp|home|userprofile|appdata|localappdata|comspec)$/i.test(key)));

export function standaloneProcesses(cwd, secrets = []) {
  let active;
  let interrupted = false;
  let cleaning = false;
  const interrupt = () => {
    interrupted = true;
    process.exitCode = 1;
    if (!cleaning) active?.abort();
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  return {
    get interrupted() { return interrupted; },
    beginCleanup() { cleaning = true; },
    dispose() { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt); },
    async run(command, args, { env = cleanProcessEnv(), visible = false, timeout = 120000, workdir = cwd } = {}) {
      if (interrupted && !cleaning) throw new Error('Interrupted');
      const controller = new AbortController();
      active = controller;
      const sensitive = [...secrets, ...Object.entries(env).filter(([key]) => /SECRET|PASSWORD|TOKEN|_RUN$|DATABASE_URL|REDIS_URL/i.test(key)).map(([, value]) => value)];
      try {
        const output = await runProcess(command, args, { env, cwd: workdir, timeout, signal: controller.signal });
        if (interrupted && !cleaning) throw new Error('Interrupted');
        if (visible && output) console.log(redactDiagnostics(output, sensitive));
        return output;
      } catch (error) { throw new Error(redactDiagnostics(error.message, sensitive)); }
      finally { if (active === controller) active = undefined; }
    },
  };
}

export function postgresSql(execute, pg, username, database, password) {
  return statement => execute(['exec', '-e', `PGPASSWORD=${password}`, '-e', 'PGCONNECT_TIMEOUT=2', pg,
    'psql', '-X', '-w', '-h', '127.0.0.1', '-p', '5432', '-U', username, '-d', database,
    '-v', 'ON_ERROR_STOP=1', '-Atc', statement], 15000);
}

export async function probePostgres(execute, pg, username, database, password) {
  await execute(['exec', pg, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', username, '-d', database], 3000);
  const sql = postgresSql((args) => execute(args, 3000), pg, username, database, password);
  if (await sql('SELECT 1') !== '1') throw new Error('Authenticated SQL readiness failed');
}

export async function waitForServices({ execute, pg, cache, username, database, password, interrupted }) {
  async function ready(check) {
    const deadline = Date.now() + 45000;
    let lastError;
    while (Date.now() < deadline) {
      if (interrupted()) throw new Error('Interrupted');
      try { await check(); return; }
      catch (error) { lastError = error; if (interrupted()) throw new Error('Interrupted'); }
      await delay(Math.min(500, Math.max(0, deadline - Date.now())));
    }
    throw new Error(`Disposable service readiness timed out: ${lastError?.message}`);
  }
  await ready(() => probePostgres(execute, pg, username, database, password));
  await ready(async () => {
    if (await execute(['exec', cache, 'redis-cli', '-h', '127.0.0.1', '-p', '6379', '--raw', 'PING'], 3000) !== 'PONG') {
      throw new Error('Unexpected Redis readiness response');
    }
  });
  const sql = postgresSql(execute, pg, username, database, password);
  if (await sql("SELECT current_database() || ':' || current_user") !== `${database}:${username}`) throw new Error('Disposable database identity mismatch');
  if (await sql("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'") !== '0') throw new Error('Disposable database is not empty');
  return sql;
}

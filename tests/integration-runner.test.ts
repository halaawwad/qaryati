import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkInventory, checkReport, suites, verifyContainer } from '../scripts/integration-manifest.mjs';
import { runProcess } from '../scripts/integration-process.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const processOptions = { cwd: root, env: { ...process.env, NODE_OPTIONS: '' }, timeout: 3000 };

describe('integration subprocess lifecycle', () => {
  it('requires zero exit status and rejects spawn failures', async () => {
    await expect(runProcess(process.execPath, ['-e', 'console.log("ok")'], processOptions)).resolves.toBe('ok');
    await expect(runProcess(process.execPath, ['-e', 'process.exit(17)'], processOptions)).rejects.toThrow('exit 17');
    await expect(runProcess('qaryati-nonexistent-test-executable', [], processOptions)).rejects.toThrow('could not start');
  });
  it('rejects an already aborted command instead of executing it', async () => {
    await expect(runProcess(process.execPath, ['-e', 'process.exit(0)'],
      { ...processOptions, signal: AbortSignal.abort() })).rejects.toThrow('Interrupted');
  });
  it.each(['timeout', 'interrupt'])('fails on %s and kills the child and its descendant', async mode => {
    const temporary = mkdtempSync(join(tmpdir(), 'qaryati-process-'));
    const pidFile = join(temporary, 'pids.json');
    const controller = new AbortController();
    const code = `const {spawn}=require('node:child_process');
      const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
      const {writeFileSync,renameSync}=require('node:fs');
      // Publish complete JSON before the parent observes the readiness file.
      writeFileSync(process.argv[1]+'.tmp',JSON.stringify([process.pid,child.pid]));
      renameSync(process.argv[1]+'.tmp',process.argv[1]);
      process.on('SIGTERM',()=>process.exit(0)); setInterval(()=>{},1000);`;
    const execution = runProcess(process.execPath, ['-e', code, pidFile],
      { ...processOptions, timeout: 4000, signal: controller.signal });
    // Attach rejection handling immediately, including while waiting for the fixture.
    const outcome = execution.then(() => 'unexpected success', (error: Error) => error.message);
    try {
      const deadline = Date.now() + 3000;
      while (!existsSync(pidFile) && Date.now() < deadline) await delay(25);
      expect(existsSync(pidFile)).toBe(true);
      const pids: number[] = JSON.parse(readFileSync(pidFile, 'utf8'));
      if (mode === 'interrupt') controller.abort();
      expect(await outcome).toContain(mode === 'timeout' ? 'timed out' : 'interrupted');
      for (const pid of pids) {
        const gone = () => { try { process.kill(pid, 0); return false; } catch { return true; } };
        const deadline = Date.now() + 2000;
        while (!gone() && Date.now() < deadline) await delay(25);
        expect(gone()).toBe(true);
      }
    } finally {
      controller.abort(); await outcome;
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 15000);
});
const file = 'geo.integration.ts';
const report = () => ({ success: true, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
  numPendingTests: 0, numTodoTests: 0, testResults: [{ name: resolve(root, 'tests/integration', file),
    status: 'passed', assertionResults: [{ status: 'passed' }] }] });

describe('mandatory integration execution', () => {
  it('maps every actual integration file exactly once', () => {
    expect(() => checkInventory(root)).not.toThrow();
    expect(() => checkInventory(root, suites.slice(1))).toThrow('inventory mismatch');
    expect(() => checkInventory(root, [...suites, suites[0]])).toThrow('inventory mismatch');
  });
  it('fails closed when a new nested suite has no target mapping', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'qaryati-inventory-'));
    try {
      mkdirSync(join(temporary, 'tests/integration/nested'), { recursive: true });
      writeFileSync(join(temporary, 'tests/integration/nested/new.integration.ts'), '');
      expect(() => checkInventory(temporary, [])).toThrow('inventory mismatch');
    } finally { rmSync(temporary, { recursive: true, force: true }); }
  });
  it('accepts positive execution without a fixed test count', () => {
    expect(checkReport(report(), file, root)).toEqual({ suite: file, executed: 1, passed: 1, failed: 0, skipped: 0 });
    const larger = report();
    larger.testResults[0]!.assertionResults.push({ status: 'passed' });
    larger.numTotalTests = larger.numPassedTests = 2;
    expect(checkReport(larger, file, root).executed).toBe(2);
  });
  it.each(['failed', 'pending', 'skipped', 'todo', 'disabled'])('rejects a %s test even with success=true', status => {
    const value = report(); value.testResults[0]!.assertionResults[0]!.status = status;
    expect(() => checkReport(value, file, root)).toThrow();
  });
  it('rejects missing, extra, wrong and empty suites and hook errors', () => {
    const missing = report(); missing.testResults = [];
    const extra = report(); extra.testResults.push(extra.testResults[0]!);
    const wrong = report(); wrong.testResults[0]!.name = resolve(root, 'wrong.ts');
    const empty = report(); empty.testResults[0]!.assertionResults = [];
    const hook = report(); hook.testResults[0]!.status = 'failed';
    for (const value of [undefined, {}, missing, extra, wrong, empty, hook, { ...report(), success: false }]) {
      expect(() => checkReport(value, file, root)).toThrow();
    }
  });
  it.each(['numTotalTests', 'numPassedTests', 'numFailedTests', 'numPendingTests', 'numTodoTests'])('rejects inconsistent %s', key => {
    expect(() => checkReport({ ...report(), [key]: 99 }, file, root)).toThrow();
  });
});

const container = () => ({ Config: { Labels: { 'qaryati.integration-run': 'owner' } }, State: { Running: true },
  HostConfig: { Tmpfs: { '/data': '' } }, Mounts: [] as Array<{ Type: string }>,
  NetworkSettings: { Ports: { '6379/tcp': [{ HostIp: '127.0.0.1', HostPort: '45678' }] } } });
describe('infrastructure identity', () => {
  it('accepts owned tmpfs storage and loopback bindings', () => {
    expect(verifyContainer(container(), 'owner', 6379, '/data')).toBe('45678');
  });
  it('rejects foreign ownership, persistence, stopped services and exposed ports', () => {
    const foreign = container(); foreign.Config.Labels['qaryati.integration-run'] = 'other';
    const volume = container(); volume.Mounts.push({ Type: 'volume' });
    const bind = container(); bind.Mounts.push({ Type: 'bind' });
    const stopped = container(); stopped.State.Running = false;
    const exposed = container(); exposed.NetworkSettings.Ports['6379/tcp'][0]!.HostIp = '0.0.0.0';
    const disk = container(); disk.HostConfig.Tmpfs = {} as { '/data': string };
    for (const value of [foreign, volume, bind, stopped, exposed, disk]) {
      expect(() => verifyContainer(value, 'owner', 6379, '/data')).toThrow();
    }
  });
});

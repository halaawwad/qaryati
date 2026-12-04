import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { runReportedSuite, redactDiagnostics } from '../scripts/integration-diagnostics.mjs';
import { runProcess } from '../scripts/integration-process.mjs';

const root = process.cwd();
const file = 'fixture.integration.ts';
const passed = () => ({ success: true, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
  numPendingTests: 0, numTodoTests: 0, testResults: [{ name: resolve(root, 'tests/integration', file),
    status: 'passed', assertionResults: [{ status: 'passed', fullName: 'fixture works', failureMessages: [] as string[] }] }] });
async function fixture(contents: unknown, failure?: string) {
  const directory = mkdtempSync(join(tmpdir(), 'qaryati-diagnostics-'));
  const reportPath = join(directory, 'report.json');
  try {
    if (contents !== undefined) writeFileSync(reportPath, typeof contents === 'string' ? contents : JSON.stringify(contents));
    return await runReportedSuite({ reportPath, file, root,
      execute: async () => { if (failure) throw new Error(failure); } });
  } finally {
    rmSync(directory, { recursive: true, force: true });
    expect(existsSync(directory)).toBe(false);
  }
}
describe('failed-suite diagnostics survive report cleanup', () => {
  it.each([
    ['password=synthetic-one token:synthetic-two', 'password=[redacted] token:[redacted]'],
    ['{"password":"synthetic value", "expected":409}', '{"password":"[redacted]", "expected":409}'],
    ["'secret' = 'synthetic value' actual=403", "'secret' = '[redacted]' actual=403"],
    ['token="synthetic value with spaces"', 'token="[redacted]"'],
    [String.raw`{"apiKey":"synthetic\"quote\\slash\nline", "actual":403}`, '{"apiKey":"[redacted]", "actual":403}'],
    [String.raw`'api-key':'synthetic\'quote' expected=409`, "'api-key':'[redacted]' expected=409"],
  ])('redacts credential assignment %s while retaining surrounding details', (input, expected) => {
    expect(redactDiagnostics(input)).toBe(expected);
  });
  it.each(['password', 'PASSWORD', 'db_password', 'clientSecret', 'JWT_ACCESS_SECRET', 'token', 'accessToken', 'refresh_token', 'apiKey', 'api_key', 'api-key'])('redacts JSON field %s', field => {
    const input = JSON.stringify({ [field]: 'synthetic "escaped" value\\with spaces', expected: 409, actual: 403 });
    expect(JSON.parse(redactDiagnostics(input))).toEqual({ [field]: '[redacted]', expected: 409, actual: 403 });
  });
  it('retains non-sensitive assertion fields and applies existing redaction layers together', () => {
    const input = '{"token":"synthetic token", "tokenCount":3, "expected":409} literal-synthetic-secret postgresql://u:p@host/db redis://u:p@host Bearer synthetic-bearer';
    const output = redactDiagnostics(input, ['literal-synthetic-secret']);
    expect(output).toBe('{"token":"[redacted]", "tokenCount":3, "expected":409} [redacted] [connection URL redacted] [connection URL redacted] Bearer [redacted]');
  });
  it('sanitizes process and report errors without retaining an unsanitized cause', async () => {
    const error = await fixture({ testResults: [{ name: file, message: '{"api_key":"synthetic report secret"} expected 409' }] }, 'exit 1 {"password":"synthetic process secret"}').catch(error => error);
    expect(error.message).toContain('exit 1'); expect(error.message).toContain('expected 409');
    expect(error.message).not.toContain('synthetic');
    expect(error.cause).toBeUndefined();
    expect(error.message.length).toBeLessThanOrEqual(100001);
  });
  it('publishes diagnostics from an actual failed child before removing its report', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'qaryati-diagnostics-child-'));
    const reportPath = join(directory, 'report.json');
    const output = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      try {
        await runReportedSuite({ reportPath, file, root, execute: () => runProcess(process.execPath,
          ['-e', `require('node:fs').writeFileSync(process.argv[1], JSON.stringify({testResults:[{name:'controlled suite',status:'failed',assertionResults:[{fullName:'controlled assertion',status:'failed',failureMessages:['AssertionError: fixture failure\\n at fixture.ts:42:7']}]}]})); process.exit(19)`, reportPath],
          { cwd: root, env: { ...process.env, NODE_OPTIONS: '' }, timeout: 5000 }) });
        throw new Error('Unexpected successful fixture');
      } catch (error) { console.error((error as Error).message); }
      finally { rmSync(directory, { recursive: true, force: true }); }
      expect(existsSync(directory)).toBe(false);
      expect(output).toHaveBeenCalledTimes(1);
      const diagnostic = output.mock.calls[0]![0];
      for (const text of ['exit 19', 'controlled suite', 'controlled assertion', 'fixture.ts:42:7']) expect(diagnostic).toContain(text);
    } finally { output.mockRestore(); rmSync(directory, { recursive: true, force: true }); }
  });
  it('reserves space for assertion diagnostics despite verbose child output', async () => {
    const error = await fixture({ testResults: [{ name: file, message: 'important assertion stack' }] }, 'exit 1\n' + 'x'.repeat(150000)).catch(error => error);
    expect(error.message).toContain('exit 1');
    expect(error.message).toContain('important assertion stack');
    expect(error.message.length).toBeLessThanOrEqual(100001);
  });
  it('includes suite, assertion and stack without swallowing the original nonzero exit', async () => {
    const report = passed(); report.success = false; report.testResults[0]!.status = 'failed';
    report.testResults[0]!.assertionResults[0] = { status: 'failed', fullName: 'fixture rejects stale version', failureMessages: ['AssertionError: expected 409\n at fixture.ts:42:7'] };
    const error = await fixture(report, 'vitest failed (exit 1)').catch(error => error);
    for (const text of [file, 'fixture rejects stale version', 'expected 409', 'fixture.ts:42:7', 'exit 1']) expect(error.message).toContain(text);
  });
  it.each([undefined, '{', { testResults: [] }, { testResults: {} }])('preserves original error with missing or invalid report %j', async report => {
    const error = await fixture(report, 'vitest failed (exit 17)').catch(error => error);
    expect(error.message).toContain('exit 17');
    expect(error.message).toMatch(/missing|malformed|Incomplete/);
  });
  it.each(['timed out', 'interrupted'])('surfaces partial diagnostics after %s', async failure => {
    const error = await fixture({ testResults: [{ name: file, status: 'failed', message: 'beforeAll failure at fixture.ts:12' }] }, failure).catch(error => error);
    expect(error.message).toContain(failure);
    expect(error.message).toContain('beforeAll failure at fixture.ts:12');
    expect(error.message).toContain('Incomplete report');
  });
  it('never accepts a successful report after subprocess failure', async () => {
    await expect(fixture(passed(), 'exit 1')).rejects.toThrow('exit 1');
  });
  it('retains dynamic positive-count checks on success', async () => {
    expect(await fixture(passed())).toEqual({ suite: file, executed: 1, passed: 1, failed: 0, skipped: 0 });
    const report = passed(); report.testResults[0]!.assertionResults.push(report.testResults[0]!.assertionResults[0]!);
    report.numTotalTests = report.numPassedTests = 2;
    expect((await fixture(report)).passed).toBe(2);
  });
  it.each(['numTotalTests', 'numPassedTests', 'numFailedTests', 'numPendingTests', 'numTodoTests'])('still rejects inconsistent %s', key => {
    return expect(fixture({ ...passed(), [key]: 99 })).rejects.toThrow('inconsistent');
  });
  it('rejects missing reports even with exit zero', async () => {
    await expect(fixture(undefined)).rejects.toThrow('file missing');
  });
  it('redacts credentials, known secrets and bearer tokens from diagnostics', () => {
    const result = redactDiagnostics('postgresql://user:pass@host/db redis://user:pass@host Bearer private password=hidden token=hidden2 literal-secret', ['literal-secret']);
    for (const secret of ['user:pass', 'private', 'hidden', 'literal-secret']) expect(result).not.toContain(secret);
  });
});

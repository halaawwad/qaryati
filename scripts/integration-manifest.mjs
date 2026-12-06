import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Explicit ownership: a newly added integration file must be assigned a target.
export const suites = [
  ...['change-requests.pool', 'change-requests.read', 'change-requests.reject', 'change-requests.submit',
    'population', 'population.preferred', 'population.read', 'population.review', 'sources',
    'ownership', 'villages.names-review', 'villages.names-unique', 'villages.nearby-deleted', 'villages.search']
    .map(name => ({ file: `${name}.postgres.integration.ts`, target: 'legacy' })),
  ...['economy', 'events', 'facilities', 'heritage', 'landmarks', 'statistics', 'growth']
    .map(target => ({ file: `${target === 'growth' ? 'population-growth' : target}.postgres.integration.ts`, target })),
  { file: 'geo.integration.ts', target: 'geo' },
  { file: 'coverage.postgres.integration.ts', target: 'coverage' },
];

export function checkInventory(root, manifest = suites) {
  const actual = readdirSync(resolve(root, 'tests/integration'), { recursive: true })
    .filter(file => file.endsWith('.integration.ts')).map(file => file.replaceAll('\\', '/')).sort();
  const expected = manifest.map(s => s.file).sort();
  if (new Set(expected).size !== expected.length || JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Integration inventory mismatch. Discovered: ${actual.join(', ')}; mapped: ${expected.join(', ')}`);
  }
}

export function checkReport(report, file, root) {
  const results = report?.testResults;
  if (report?.success !== true || !Array.isArray(results) || results.length !== 1 ||
      resolve(results[0].name) !== resolve(root, 'tests/integration', file)) {
    throw new Error(`Missing, unexpected or unsuccessful suite: ${file}`);
  }
  const assertions = results[0].assertionResults;
  if (results[0].status !== 'passed' || !Array.isArray(assertions) || assertions.length === 0 ||
      assertions.some(test => test.status !== 'passed') ||
      report.numTotalTests !== assertions.length || report.numPassedTests !== assertions.length ||
      report.numFailedTests !== 0 || report.numPendingTests !== 0 || report.numTodoTests !== 0) {
    throw new Error(`Failed, skipped, empty or inconsistent test execution: ${file}`);
  }
  return { suite: file, executed: assertions.length, passed: assertions.length, failed: 0, skipped: 0 };
}

export function verifyContainer(info, token, port, dataPath) {
  const binding = info.NetworkSettings.Ports[`${port}/tcp`];
  if (info.Config.Labels?.['qaryati.integration-run'] !== token || !info.State.Running ||
      !Object.hasOwn(info.HostConfig.Tmpfs ?? {}, dataPath) ||
      info.Mounts.some(m => m.Type === 'bind' || m.Type === 'volume') ||
      binding?.length !== 1 || binding[0].HostIp !== '127.0.0.1') {
    throw new Error('Disposable container ownership, storage or binding mismatch');
  }
  return binding[0].HostPort;
}

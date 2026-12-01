// Fails CI on any high or critical npm advisory that the team has not reviewed.
// Accepted advisories are listed below with the reason; see docs/security.md (Dependency audit).
// Usage: node scripts/audit-check.mjs   (or pipe `npm audit --json` into it with --stdin)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ACCEPTED = new Map([
  ['GHSA-ggr8-5vv4-36mx', 'deepmerge-ts via @prisma/config: Prisma CLI config loading only; fix needs Prisma 7'],
  ['GHSA-7589-6fvf-x4pw', 'effect via @prisma/config: Prisma CLI config loading only; fix needs Prisma 7'],
]);
const BLOCKING = new Set(['high', 'critical']);

function readAudit() {
  if (process.argv.includes('--stdin')) return readFileSync(0, 'utf8');
  // `npm run audit:check` sets npm_execpath, so npm runs through node without a shell on every OS.
  const npmCli = process.env.npm_execpath;
  try {
    return npmCli
      ? execFileSync(process.execPath, [npmCli, 'audit', '--json'], { encoding: 'utf8' })
      : execFileSync('npm', ['audit', '--json'], { encoding: 'utf8' });
  } catch (err) {
    // npm audit exits non-zero when it finds anything; the JSON report is still on stdout.
    if (err.stdout) return err.stdout;
    throw err;
  }
}

// Fail closed: a report npm could not produce (registry down, bad lockfile, ...) must not pass as "no findings".
export function validateReport(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) throw new Error('npm audit did not return a JSON object');
  if (report.error) throw new Error(`npm audit failed: ${report.error.summary ?? report.error.code ?? JSON.stringify(report.error)}`);
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(report.vulnerabilities) || !isObject(report.metadata?.vulnerabilities)) {
    throw new Error('npm audit report is missing vulnerabilities or metadata.vulnerabilities');
  }
}

export function findUnreviewed(report) {
  validateReport(report);
  const found = [];
  for (const [name, vuln] of Object.entries(report.vulnerabilities ?? {})) {
    for (const via of vuln.via ?? []) {
      // A string means "vulnerable through another package"; that package is checked on its own entry.
      if (typeof via === 'string' || !BLOCKING.has(via.severity)) continue;
      const id = String(via.url ?? '').split('/').pop();
      if (!ACCEPTED.has(id)) found.push({ name, id: id || via.title, severity: via.severity });
    }
  }
  return found;
}

// Run only when executed directly, so tests can import findUnreviewed.
if (process.argv[1]?.endsWith('audit-check.mjs')) {
  let report;
  let unreviewed;
  try {
    report = JSON.parse(readAudit());
    unreviewed = findUnreviewed(report);
  } catch (err) {
    console.error(`Dependency audit could not run: ${err.message}`);
    process.exit(1);
  }
  const counts = report.metadata.vulnerabilities;
  console.log(`npm audit: ${counts.high ?? 0} high, ${counts.critical ?? 0} critical (${ACCEPTED.size} reviewed advisories accepted)`);
  if (unreviewed.length > 0) {
    for (const v of unreviewed) console.error(`Unreviewed ${v.severity} advisory ${v.id} in ${v.name}`);
    console.error('Fix it, or review it and add it to ACCEPTED with a reason (and to docs/security.md).');
    process.exit(1);
  }
  console.log('No unreviewed high or critical advisories.');
}

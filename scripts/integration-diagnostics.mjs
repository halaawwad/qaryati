import { readFileSync, statSync } from 'node:fs';
import { checkReport } from './integration-manifest.mjs';

export function redactDiagnostics(value, secrets = []) {
  let text = String(value);
  for (const secret of secrets) if (secret) text = text.replaceAll(secret, '[redacted]');
  return text.replace(/(?:postgres(?:ql)?|redis):\/\/[^\s"']+/gi, '[connection URL redacted]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
    // Match paired key/value quotes and escaped characters without consuming
    // adjacent assertion fields. This covers common formats, not arbitrary secrets.
    .replace(/((?<![\w-])(["']?)[\w-]*(?:password|secret|token|api[_-]?key)\2\s*[=:]\s*)("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^\s,"'}]+)/gi,
      (_match, prefix, _keyQuote, value) => {
        const quote = value[0] === '"' || value[0] === "'" ? value[0] : '';
        return `${prefix}${quote}[redacted]${quote}`;
      });
}

function describeReport(report) {
  const lines = [];
  if (!Array.isArray(report?.testResults) || !report.testResults.length) {
    lines.push('Incomplete report: no suite results available.');
  }
  for (const suite of Array.isArray(report?.testResults) ? report.testResults : []) {
    lines.push(`Suite: ${suite?.name ?? '(unnamed)'} [${suite?.status ?? 'incomplete'}]`);
    if (suite?.message) lines.push(String(suite.message));
    if (!Array.isArray(suite?.assertionResults)) lines.push('Incomplete report: no assertion results available.');
    for (const test of Array.isArray(suite?.assertionResults) ? suite.assertionResults : []) {
      if (test?.status === 'passed') continue;
      lines.push(`Test: ${test?.fullName || test?.title || '(unnamed)'} [${test?.status ?? 'incomplete'}]`);
      if (Array.isArray(test?.failureMessages)) lines.push(...test.failureMessages.map(String));
    }
  }
  for (const error of Array.isArray(report?.unhandledErrors) ? report.unhandledErrors : []) lines.push(String(error?.stack || error?.message || error));
  return lines.join('\n');
}

// Read diagnostics even when Vitest rejects. Never turn a process failure into a
// successful suite, and never let a malformed report hide the original failure.
export async function runReportedSuite({ execute, reportPath, file, root, redact = redactDiagnostics }) {
  let original;
  try { await execute(); } catch (error) { original = error; }
  let report;
  let diagnostic;
  try {
    if (statSync(reportPath).size > 10 * 1024 * 1024) throw new Error('Report exceeds diagnostic size limit');
    report = JSON.parse(readFileSync(reportPath, 'utf8'));
    diagnostic = describeReport(report);
    if (!original) return checkReport(report, file, root);
  } catch (error) {
    diagnostic = `${diagnostic ?? ''}\nReport unavailable, malformed or invalid: ${error.code === 'ENOENT' ? 'file missing' : error.message}`;
  }
  const reason = original ? original.message || String(original) : 'Suite report validation failed';
  // Redact before bounding output so a truncated credential cannot evade matching.
  // Reserve space for assertion diagnostics even if subprocess output is verbose.
  throw new Error(`${redact(`${file}: ${reason}`).slice(0, 20000)}\n${redact(diagnostic).slice(0, 80000)}`);
}

import { describe, expect, it } from 'vitest';
import { findUnreviewed } from '../scripts/audit-check.mjs';

const advisory = (id: string, severity: string) => ({ url: `https://github.com/advisories/${id}`, severity, title: id });
const report = (vulnerabilities: Record<string, unknown>) => ({
  vulnerabilities,
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
});

describe('audit-check', () => {
  it('accepts the reviewed Prisma advisories and transitive entries', () => {
    expect(findUnreviewed(report({
      prisma: { via: ['@prisma/config'] },
      'deepmerge-ts': { via: [advisory('GHSA-ggr8-5vv4-36mx', 'high')] },
      effect: { via: [advisory('GHSA-7589-6fvf-x4pw', 'high')] },
    }))).toEqual([]);
  });

  it('passes a clean report with no vulnerabilities', () => {
    expect(findUnreviewed(report({}))).toEqual([]);
  });

  it('reports a new high or critical advisory', () => {
    expect(findUnreviewed(report({
      express: { via: [advisory('GHSA-new1-new1-new1', 'critical')] },
      zod: { via: [advisory('GHSA-new2-new2-new2', 'high')] },
    }))).toEqual([
      { name: 'express', id: 'GHSA-new1-new1-new1', severity: 'critical' },
      { name: 'zod', id: 'GHSA-new2-new2-new2', severity: 'high' },
    ]);
  });

  it('ignores low and moderate advisories', () => {
    expect(findUnreviewed(report({ foo: { via: [advisory('GHSA-low1-low1-low1', 'moderate')] } }))).toEqual([]);
  });

  describe('fails closed when npm audit did not produce a real report', () => {
    it('npm returned an error object (for example the registry is unreachable)', () => {
      expect(() => findUnreviewed({ error: { code: 'ENOTFOUND', summary: 'request to registry.npmjs.org failed' } }))
        .toThrow(/npm audit failed: request to registry.npmjs.org failed/);
    });

    it('the vulnerabilities object is missing', () => {
      expect(() => findUnreviewed({ metadata: { vulnerabilities: {} } })).toThrow(/missing vulnerabilities/);
    });

    it('the metadata counts are missing', () => {
      expect(() => findUnreviewed({ vulnerabilities: {} })).toThrow(/missing vulnerabilities/);
    });

    it('the report is not an object', () => {
      expect(() => findUnreviewed(null)).toThrow(/did not return a JSON object/);
      expect(() => findUnreviewed([])).toThrow(/did not return a JSON object/);
    });
  });
});

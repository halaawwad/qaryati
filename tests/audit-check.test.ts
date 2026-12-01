import { describe, expect, it } from 'vitest';
import { findUnreviewed } from '../scripts/audit-check.mjs';

const advisory = (id: string, severity: string) => ({ url: `https://github.com/advisories/${id}`, severity, title: id });

describe('audit-check', () => {
  it('accepts the reviewed Prisma advisories and transitive entries', () => {
    const report = {
      vulnerabilities: {
        prisma: { via: ['@prisma/config'] },
        'deepmerge-ts': { via: [advisory('GHSA-ggr8-5vv4-36mx', 'high')] },
        effect: { via: [advisory('GHSA-7589-6fvf-x4pw', 'high')] },
      },
    };
    expect(findUnreviewed(report)).toEqual([]);
  });

  it('reports a new high or critical advisory', () => {
    const report = {
      vulnerabilities: {
        express: { via: [advisory('GHSA-new1-new1-new1', 'critical')] },
        zod: { via: [advisory('GHSA-new2-new2-new2', 'high')] },
      },
    };
    expect(findUnreviewed(report)).toEqual([
      { name: 'express', id: 'GHSA-new1-new1-new1', severity: 'critical' },
      { name: 'zod', id: 'GHSA-new2-new2-new2', severity: 'high' },
    ]);
  });

  it('ignores low and moderate advisories', () => {
    const report = { vulnerabilities: { foo: { via: [advisory('GHSA-low1-low1-low1', 'moderate')] } } };
    expect(findUnreviewed(report)).toEqual([]);
  });
});

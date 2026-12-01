import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SourceType, type PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { seedSources } from '../prisma/seed-sources.js';

const data = JSON.parse(readFileSync('prisma/data/localities.json', 'utf8'));
const expected: Record<string, SourceType> = {
  'pcbs-nablus-2021': 'GOVERNMENT', 'pcbs-ramallah-2021': 'GOVERNMENT',
  'pcbs-bethlehem-2021': 'GOVERNMENT', 'pcbs-qalqilya-2021': 'GOVERNMENT',
  'arij-beita-2014': 'ARTICLE', 'arij-aqraba-2014': 'ARTICLE',
  'arij-huwwara-2014': 'ARTICLE', 'arij-awarta-2014': 'ARTICLE',
  'arij-jammain-2014': 'ARTICLE', 'arij-sinjil-2012': 'ARTICLE',
  'arij-battir-2010': 'ARTICLE', 'arij-kafr-qaddum-2013': 'ARTICLE',
  'arij-jayyus-2013': 'ARTICLE', 'unesco-battir': 'WEBSITE',
  'unesco-sebastia-2026': 'WEBSITE', 'alquds-jammain-ebiv-2021': 'ARTICLE',
};

// Pin the existing deterministic identifier algorithm independently of the helper.
function oldId(key: string): string {
  const hex = createHash('sha256').update(`source:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16]!, 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

describe('source seed', () => {
  it('creates and repairs every seed type while preserving identifiers, references and unrelated records on rerun', async () => {
    const rows = new Map<string, Record<string, unknown>>();
    const unrelated = { id: 'user-source', sourceType: 'BOOK', title: 'User record' };
    rows.set(unrelated.id, { ...unrelated });
    const upsert = vi.fn(async ({ where, create, update }) => {
      rows.set(where.id, rows.has(where.id) ? { ...rows.get(where.id), ...update } : { ...create });
    });
    const prisma = { source: { upsert } } as unknown as Pick<PrismaClient, 'source'>;
    expect(data.sources).toHaveLength(Object.keys(expected).length);
    expect(new Set(data.sources.map((s: { id: string }) => s.id)).size).toBe(data.sources.length);
    const ids = await seedSources(prisma, data.sources);
    for (const source of data.sources) {
      expect(Object.values(SourceType)).toContain(source.sourceType);
      expect(source.sourceType).toBe(expected[source.id]);
      expect(ids.get(source.id)).toBe(oldId(source.id));
      expect(rows.get(oldId(source.id))?.sourceType).toBe(expected[source.id]);
      rows.set(oldId(source.id), { ...rows.get(oldId(source.id)), sourceType: 'GOVERNMENT', verificationStatus: 'VERIFIED', version: 7, citationText: 'retained' });
    }
    const references = data.villages.flatMap((v: { populationRecords: { sourceId: string }[] }) => v.populationRecords.map(p => ids.get(p.sourceId)));
    expect(references.length).toBeGreaterThan(0);
    const rerunIds = await seedSources(prisma, data.sources);
    expect(rerunIds).toEqual(ids);
    expect(rows.size).toBe(data.sources.length + 1);
    expect(rows.get(unrelated.id)).toEqual(unrelated);
    for (const source of data.sources) {
      expect(rows.get(oldId(source.id))).toMatchObject({ sourceType: expected[source.id], verificationStatus: 'VERIFIED', version: 7, citationText: 'retained' });
    }
    expect(references.every((id: string | undefined) => id !== undefined && rows.has(id))).toBe(true);
    expect(upsert).toHaveBeenCalledTimes(data.sources.length * 2);
  });
});

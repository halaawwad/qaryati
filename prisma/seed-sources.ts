import { createHash } from 'node:crypto';
import type { PrismaClient, SourceType } from '@prisma/client';

type SeedSource = {
  id: string;
  organization: string;
  title: string;
  url: string;
  year: number;
  sourceType: SourceType;
};

export function deterministicUuid(input: string): string {
  const hex = createHash('sha256').update(input).digest('hex');
  const variant = ((Number.parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return [hex.slice(0, 8), hex.slice(8, 12), `4${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`, hex.slice(20, 32)].join('-');
}

export async function seedSources(
  prisma: Pick<PrismaClient, 'source'>,
  sources: SeedSource[],
): Promise<Map<string, string>> {
  const idsByJsonId = new Map<string, string>();
  for (const source of sources) {
    const id = deterministicUuid(`source:${source.id}`);
    idsByJsonId.set(source.id, id);
    const fields = {
      title: source.title,
      publisher: source.organization,
      url: source.url,
      year: source.year,
      sourceType: source.sourceType,
    };
    await prisma.source.upsert({ where: { id }, update: fields, create: { id, ...fields } });
  }
  return idsByJsonId;
}

import { prisma } from './db.js';

export type OwnedEntity =
  | 'village' | 'villageName' | 'source' | 'historicalEvent' | 'landmark'
  | 'heritageItem' | 'economicActivity' | 'facility' | 'populationRecord';

export type OwnedIdsReader = (entity: OwnedEntity, ids: string[], userId: string) => Promise<Set<string>>;

// Only ids come back: creator ids never leave this query, so they cannot reach a response.
type IdDelegate = { findMany(args: { where: { id: { in: string[] }; createdById: string }; select: { id: true } }): Promise<Array<{ id: string }>> };

export const readOwnedIds: OwnedIdsReader = async (entity, ids, userId) => {
  if (ids.length === 0) return new Set();
  const delegate = prisma[entity] as unknown as IdDelegate;
  const rows = await delegate.findMany({ where: { id: { in: ids }, createdById: userId }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
};

/**
 * Adds `isOwn` to each item for an authenticated viewer. Guests get the items unchanged, so
 * their response bodies are exactly as before.
 */
export async function withOwnership<T extends { id: string }>(
  viewer: { id: string } | undefined,
  entity: OwnedEntity,
  items: T[],
  read: OwnedIdsReader = readOwnedIds,
): Promise<Array<T & { isOwn?: boolean }>> {
  if (!viewer) return items;
  const owned = await read(entity, items.map((item) => item.id), viewer.id);
  return items.map((item) => ({ ...item, isOwn: owned.has(item.id) }));
}

export async function oneWithOwnership<T extends { id: string }>(
  viewer: { id: string } | undefined,
  entity: OwnedEntity,
  item: T,
  read: OwnedIdsReader = readOwnedIds,
): Promise<T & { isOwn?: boolean }> {
  const [result] = await withOwnership(viewer, entity, [item], read);
  return result as T & { isOwn?: boolean };
}

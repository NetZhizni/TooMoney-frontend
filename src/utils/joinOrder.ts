import type { UserDirectoryEntry } from '../db/schema'

/**
 * Directory rows in the order members joined the family (see
 * UserDirectoryEntry.joinOrder). Rows not yet stamped go last, in the order
 * they came in.
 */
export function sortByJoinOrder(entries: readonly UserDirectoryEntry[]): UserDirectoryEntry[] {
  return [...entries].sort((a, b) => (a.joinOrder ?? Infinity) - (b.joinOrder ?? Infinity) || 0)
}

/**
 * Each family member's place in the "View as" list (UserSwitcherModal): the
 * signed-in user first, then everyone else in join order. An owner missing
 * from the directory (not pulled yet, or left the family) gets `ranks.size`,
 * after everyone listed.
 */
export function familyRanks(myUid: string | null, entries: readonly UserDirectoryEntry[]): Map<string, number> {
  const ranks = new Map<string, number>()
  if (myUid) ranks.set(myUid, 0)
  for (const entry of sortByJoinOrder(entries)) {
    if (!ranks.has(entry.id)) ranks.set(entry.id, ranks.size)
  }
  return ranks
}

/** Rows grouped by owner in the "View as" order (see familyRanks), each owner's own `order` kept within the group. */
export function sortByFamilyOrder<T extends { ownerId: string; order: number }>(
  rows: readonly T[],
  myUid: string | null,
  entries: readonly UserDirectoryEntry[],
): T[] {
  const ranks = familyRanks(myUid, entries)
  const rankOf = (uid: string) => ranks.get(uid) ?? ranks.size
  return [...rows].sort((a, b) => rankOf(a.ownerId) - rankOf(b.ownerId) || a.order - b.order)
}

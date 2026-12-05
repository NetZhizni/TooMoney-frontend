import type { UserDirectoryEntry } from '../db/schema'

/**
 * Directory rows in the order members joined the family (see
 * UserDirectoryEntry.joinOrder). Rows not yet stamped go last, in the order
 * they came in.
 */
export function sortByJoinOrder(entries: readonly UserDirectoryEntry[]): UserDirectoryEntry[] {
  return [...entries].sort((a, b) => (a.joinOrder ?? Infinity) - (b.joinOrder ?? Infinity) || 0)
}

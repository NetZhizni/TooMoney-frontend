/**
 * A "View as" choice: a family member's uid, or null for the merged "All"
 * view. Same convention as `viewAs.effectiveUid` (stores/viewAs.ts).
 */
export type ViewAsTarget = string | null

/**
 * The choices a swipe on the header avatar steps through, in the order
 * UserSwitcherModal lists them: "All", then the signed-in user, then everyone
 * else in the order they joined (`familyUids` comes from the profiles store,
 * already in join order). "All" is there even in a one-person family, so a
 * swipe down from your own profile always lands on it.
 */
export function viewAsCycle(selfUid: string, familyUids: readonly string[]): ViewAsTarget[] {
  return [null, selfUid, ...familyUids.filter((uid) => uid !== selfUid)]
}

/**
 * The choice one step after (`step` 1) or before (`step` -1) `current`,
 * wrapping around at either end. A `current` that isn't in the cycle (a
 * member who has since left the directory) counts as the signed-in user's
 * own spot. Undefined when there's nothing to switch to (no one signed in).
 */
export function stepViewAs(cycle: readonly ViewAsTarget[], current: ViewAsTarget, step: 1 | -1): ViewAsTarget | undefined {
  if (cycle.length < 2) return undefined
  const index = cycle.indexOf(current)
  const from = index === -1 ? 1 : index
  return cycle[(from + step + cycle.length) % cycle.length]
}

import type { Transaction } from '../types/models'

/** What a set of operations adds up to over a period — the Overview category sheet's figures. */
export interface PeriodStats {
  total: number
  count: number
  average: number
  // The single biggest operation, with its amount as `amountOf` gave it.
  largest: { tx: Transaction; amount: number } | null
}

/**
 * Total, count, average and largest operation among the operations in
 * `list` that `matches`. Amounts come from `amountOf`, which the caller has
 * already put into the shown currency (see OverviewDataView.vue's amountInBase).
 */
export function periodStats(
  list: Transaction[],
  matches: (t: Transaction) => boolean,
  amountOf: (t: Transaction) => number,
): PeriodStats {
  let total = 0
  let count = 0
  let largest: PeriodStats['largest'] = null
  for (const tx of list) {
    if (!matches(tx)) continue
    const amount = amountOf(tx)
    total += amount
    count++
    if (!largest || amount > largest.amount) largest = { tx, amount }
  }
  return { total, count, average: count ? total / count : 0, largest }
}

/**
 * Change from `previous` to `current`, in whole percent. Null when there is
 * nothing to compare with: no previous period ("all time"), or nothing in it.
 */
export function changePct(current: number, previous: number | null): number | null {
  if (previous == null || previous === 0) return null
  return Math.round(((current - previous) / Math.abs(previous)) * 100)
}

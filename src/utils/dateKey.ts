/**
 * Calendar days as 'YYYY-MM-DD' keys in the device's time zone — what date
 * pickers, rate snapshots and recurring occurrences are keyed by. No imports
 * on purpose: db/recurring.ts and the sync code use these without the i18n
 * and http modules utils/format.ts (which re-exports them) pulls in.
 */

export function dateKey(date: Date | number): string {
  const d = typeof date === 'number' ? new Date(date) : date
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * dateKey's inverse: 'YYYY-MM-DD' as local midnight of that day. Never
 * `new Date(key)` for one: a date-only string is read as UTC midnight, which
 * west of Greenwich is still the previous day here.
 */
export function dateFromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/**
 * The moment an operation picked for day `key` ('YYYY-MM-DD', local) is
 * stored at: that day, at the time of day `timeOf` has — the operation's own
 * when it's being edited, so saving it again never moves it within its day
 * (or across days), and now for a new one, so a day's operations keep the
 * order they were entered in.
 */
export function dateKeyToTimestamp(key: string, timeOf: number = Date.now()): number {
  const d = dateFromKey(key)
  const t = new Date(timeOf)
  d.setHours(t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds())
  return d.getTime()
}

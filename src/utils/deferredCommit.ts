/**
 * Runs `commit(item)` `delayMs` after `schedule`, unless `cancel` comes first.
 *
 * What makes "Undo" possible for a delete the server treats as final: the
 * record is only hidden while the undo window is open, and actually removed
 * (and queued for the server) once it closes. See stores/transactions.ts.
 */
export function createDeferredCommit<T>(commit: (item: T) => Promise<void> | void, delayMs: number) {
  const pending = new Map<string, { item: T; timer: ReturnType<typeof setTimeout> }>()

  function run(key: string): Promise<void> {
    const entry = pending.get(key)
    if (!entry) return Promise.resolve()
    clearTimeout(entry.timer)
    pending.delete(key)
    return Promise.resolve(commit(entry.item))
  }

  return {
    /** Queue `item` under `key`; an earlier item under the same key is committed first. */
    schedule(key: string, item: T): void {
      void run(key)
      pending.set(key, { item, timer: setTimeout(() => void run(key), delayMs) })
    },
    /** Drop the pending item. False when it was already committed: too late to undo. */
    cancel(key: string): boolean {
      const entry = pending.get(key)
      if (!entry) return false
      clearTimeout(entry.timer)
      pending.delete(key)
      return true
    },
    /** Whether `key` is still waiting to be committed. */
    has(key: string): boolean {
      return pending.has(key)
    },
    /** Commit everything now (page hidden, profile switch, sign-out). */
    flushAll(): Promise<void> {
      return Promise.all([...pending.keys()].map(run)).then(() => undefined)
    },
  }
}

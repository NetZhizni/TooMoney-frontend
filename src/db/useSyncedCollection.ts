import { liveQuery } from 'dexie'
import { ref, shallowRef } from 'vue'
import type { SyncableEntity } from './schema'
import { db } from './schema'
import { deleteAndQueue, putAndQueue } from './sync'
import { useAuthStore } from '../stores/auth'

/**
 * The offline-first plumbing shared by every entity store (accounts,
 * categories, transactions, recurringTemplates, budgets): a Dexie
 * `liveQuery` view (the closest analog to Firestore's `onSnapshot`,
 * including reacting to writes from other tabs) plus `put`/`removeLocal`,
 * which write straight to Dexie and queue the same change into the outbox
 * for the API (see src/db/sync/). Each store wraps this with its own
 * `add`/`update`/domain-specific helpers — this only owns the mechanical part.
 */
export function useSyncedCollection<T extends { id: string }>(entity: SyncableEntity, queryFn: () => Promise<T[]> | T[]) {
  // Shallow: the liveQuery below only ever swaps in a whole new array, so
  // that swap is the one change worth tracking. A deep ref would wrap every
  // record (thousands of transactions) in a reactive Proxy on read, for
  // nothing. The flip side: records are plain objects, never edited in
  // place. Every change is a new record put to Dexie, which comes back here
  // as a new array.
  const all = shallowRef<T[]>([])
  const loaded = ref(false)
  let subscription: { unsubscribe: () => void } | null = null

  // A record is "pending" (queued on this device, not yet confirmed by the
  // backend) exactly when it still has an entry in the outbox — there's no
  // separate synced/pending field on the record itself (see OutboxEntry's
  // doc comment: create and update both collapse into one idempotent
  // upsert), so this is derived live from the same queue src/db/sync/outbox.ts
  // drains, scoped to this entity.
  // Shallow too: always replaced with a new Set, never added to in place.
  const pendingIds = shallowRef<Set<string>>(new Set())
  let pendingSubscription: { unsubscribe: () => void } | null = null

  function isPending(id: string): boolean {
    return pendingIds.value.has(id)
  }

  function load(): Promise<void> {
    stop()
    pendingSubscription = liveQuery(() => db.outbox.where('entity').equals(entity).toArray()).subscribe({
      next: (entries) => {
        pendingIds.value = new Set(entries.map((e) => e.recordId))
      },
      error: (error) => console.error(`[${entity}] pending liveQuery failed`, error),
    })
    // Settles on the first answer either way: a first query that fails
    // (IndexedDB unavailable, storage broken) rejects, so the boot that waits
    // on it can say so and offer a retry instead of waiting forever.
    return new Promise((resolve, reject) => {
      let first = true
      subscription = liveQuery(queryFn).subscribe({
        next: (rows) => {
          all.value = rows
          loaded.value = true
          if (first) {
            first = false
            resolve()
          }
        },
        error: (error) => {
          console.error(`[${entity}] liveQuery failed`, error)
          if (first) {
            first = false
            reject(error instanceof Error ? error : new Error(String(error)))
          }
        },
      })
    })
  }

  function stop() {
    subscription?.unsubscribe()
    subscription = null
    pendingSubscription?.unsubscribe()
    pendingSubscription = null
  }

  function reset() {
    stop()
    all.value = []
    loaded.value = false
    pendingIds.value = new Set()
  }

  /** Optimistic local write (create or update — Dexie `put` is an upsert) + queue for the API, atomically (see putAndQueue). */
  async function put(record: T): Promise<void> {
    await putManyLocal([record])
  }

  /** Bulk variant of put: one Dexie write, so the liveQuery re-runs once however many records changed. */
  async function putManyLocal(records: T[]): Promise<void> {
    await putAndQueue(entity, useAuthStore().uid, records)
  }

  /**
   * Optimistic local delete + queue for the API, atomically (see deleteAndQueue).
   * `ownerId`: whose queue it goes to — the signed-in profile unless a
   * deferred delete (stores/transactions.ts's removeWithUndo) captured it
   * earlier, so it lands in the right queue even after a sign-out.
   */
  async function removeLocal(id: string, ownerId: string | null = useAuthStore().uid): Promise<void> {
    await deleteAndQueue(entity, ownerId, [id])
  }

  /**
   * Bulk variant of removeLocal — one Dexie `bulkDelete` + one batched outbox
   * write instead of N single-row deletes. Each single-row `delete()` re-runs
   * this collection's `liveQuery` (a full re-query + re-sort of the whole
   * table) and the Vue reactivity it drives, so deleting many records one at
   * a time turns an O(n) cascade (e.g. "clear all categories", which also
   * cascades into every transaction under them) into an O(n²) one. Use this
   * whenever more than a single record is being removed together.
   */
  async function removeManyLocal(ids: string[]): Promise<void> {
    await deleteAndQueue(entity, useAuthStore().uid, ids)
  }

  return { all, loaded, load, stop, reset, put, putManyLocal, removeLocal, removeManyLocal, pendingIds, isPending }
}

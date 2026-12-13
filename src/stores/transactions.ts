import { defineStore } from 'pinia'
import { computed, shallowRef, toRaw, watch } from 'vue'
import { db } from '../db/schema'
import { useSyncedCollection } from '../db/useSyncedCollection'
import { newId } from '../utils/id'
import { createDeferredCommit } from '../utils/deferredCommit'
import { useAuthStore } from './auth'
import { useViewAsStore } from './viewAs'
import { assertWritable } from './guards'
import type { Transaction } from '../types/models'

/**
 * `toOwnerId` is input-only: when set (and different from the current
 * profile), it marks a cross-profile transfer — the store derives
 * `participantIds` from it so BOTH profiles' `participantIds`-based query
 * picks up the transaction locally. It is never itself persisted on the
 * record (the backend re-derives participant_ids server-side anyway, from
 * the accounts' real owners — see upsertTransaction.js — so this is only
 * for the local Dexie index to work before that round trip completes).
 */
export type NewTransactionInput = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'ownerId' | 'participantIds'> & {
  toOwnerId?: string
}

/** How long a deleted operation can still be brought back (removeWithUndo), and its toast stays up. */
export const UNDO_MS = 5000

export const useTransactionsStore = defineStore('transactions', () => {
  const authStore = useAuthStore()
  const viewAs = useViewAsStore()
  const collection = useSyncedCollection<Transaction>('transactions', async () => {
    // 'all' mode (viewAs.effectiveUid === null): every family member's transactions, unfiltered.
    const rows =
      viewAs.mode === 'all'
        ? await db.transactions.toArray()
        : viewAs.effectiveUid
          ? await db.transactions.where('participantIds').equals(viewAs.effectiveUid).toArray()
          : []
    return rows.sort((a, b) => b.date - a.date)
  })

  function load(): Promise<void> {
    if (!authStore.uid) return Promise.resolve()
    return collection.load()
  }

  function participantsFor(ownerId: string, toOwnerId?: string): string[] {
    return toOwnerId && toOwnerId !== ownerId ? [ownerId, toOwnerId] : [ownerId]
  }

  /** `opts.id`: an id worked out for it rather than a fresh one — a recurring occurrence's (see db/recurring.ts's occurrenceId). */
  async function add(input: NewTransactionInput, opts: { id?: string } = {}): Promise<Transaction> {
    assertWritable()
    const { toOwnerId, ...rest } = input
    const now = Date.now()
    const tx: Transaction = {
      ...rest,
      id: opts.id ?? newId(),
      ownerId: authStore.uid!,
      participantIds: participantsFor(authStore.uid!, toOwnerId),
      createdAt: now,
      updatedAt: now,
    }
    await collection.put(tx)
    return tx
  }

  async function update(id: string, patch: Partial<Transaction> & { toOwnerId?: string }): Promise<Transaction | undefined> {
    assertWritable()
    const current = collection.all.value.find((t) => t.id === id)
    if (!current) return
    const { toOwnerId, ...rest } = patch
    // `all` is a shallowRef, so `current` is already a plain object. toRaw()
    // is a no-op kept as a guard: a reactive Proxy (e.g. its nested
    // `participantIds`) reaching Dexie's `put` throws DataCloneError, which
    // silently rejects the save with no visible error.
    const updated: Transaction = { ...toRaw(current), ...rest, updatedAt: Date.now() }
    if (toOwnerId !== undefined) {
      updated.participantIds = participantsFor(authStore.uid!, toOwnerId)
    }
    await collection.put(updated)
    return updated
  }

  /** Anyone in `participantIds` can delete — removing a transfer removes it for both sides. */
  async function remove(id: string): Promise<void> {
    assertWritable()
    await collection.removeLocal(id)
  }

  // ---------- Delete with "Undo" ----------
  // The server treats a delete as final (it tombstones the row, and an upsert
  // of a tombstoned id is refused), so "Undo" can't mean re-creating the row
  // after it went out. Instead the row is only hidden for UNDO_MS, and really
  // deleted (and queued) once that window closes.
  //
  // Shallow, replaced with a new Set on every change, like `all`.
  const hidden = shallowRef<ReadonlySet<string>>(new Set())
  function setHidden(update: (ids: Set<string>) => void) {
    const next = new Set(hidden.value)
    update(next)
    hidden.value = next
  }

  // A committed id stays hidden until the liveQuery drops the row, so it never flashes back for a frame.
  const committed = new Set<string>()
  // No assertWritable() here: the right was checked by removeWithUndo, and the
  // delete goes to the queue of whoever made it (`ownerId`), so switching
  // "View as" or signing out inside the window doesn't break or misfile it.
  const removals = createDeferredCommit<{ id: string; ownerId: string | null }>(async ({ id, ownerId }) => {
    committed.add(id)
    try {
      await collection.removeLocal(id, ownerId)
    } catch (error) {
      console.error('[transactions] deferred delete failed', error)
      committed.delete(id)
      setHidden((ids) => ids.delete(id))
    }
  }, UNDO_MS)

  watch(collection.all, (rows) => {
    if (!committed.size) return
    const present = new Set(rows.map((r) => r.id))
    for (const id of [...committed]) {
      if (!present.has(id)) {
        committed.delete(id)
        setHidden((ids) => ids.delete(id))
      }
    }
  })

  // The same array as the collection's while nothing is hidden, so nothing re-renders for it.
  const all = computed(() => (hidden.value.size ? collection.all.value.filter((t) => !hidden.value.has(t.id)) : collection.all.value))

  /** Deletes now as far as the UI goes; the real delete follows UNDO_MS later unless undoRemove comes first. */
  function removeWithUndo(id: string) {
    assertWritable()
    setHidden((ids) => ids.add(id))
    removals.schedule(id, { id, ownerId: authStore.uid })
  }

  /** Brings back an operation removeWithUndo hid. False when its window already closed. */
  function undoRemove(id: string): boolean {
    if (!removals.cancel(id)) return false
    setHidden((ids) => ids.delete(id))
    return true
  }

  function reset() {
    collection.reset()
    // Whatever is still pending was flushed first (App.vue's resetAllStores); what's left is stale.
    committed.clear()
    hidden.value = new Set()
  }

  function forAccount(accountId: string): Transaction[] {
    return all.value.filter((t) => t.accountId === accountId || t.toAccountId === accountId)
  }

  function forPeriod(start: number, end: number): Transaction[] {
    return all.value.filter((t) => t.date >= start && t.date <= end)
  }

  return {
    all,
    hiddenIds: hidden,
    loaded: collection.loaded,
    load,
    reset,
    isPending: collection.isPending,
    add,
    update,
    remove,
    removeWithUndo,
    undoRemove,
    flushRemovals: removals.flushAll,
    forAccount,
    forPeriod,
  }
})

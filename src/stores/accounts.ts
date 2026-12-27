import { defineStore } from 'pinia'
import { computed } from 'vue'
import { db } from '../db/schema'
import { useSyncedCollection } from '../db/useSyncedCollection'
import { atomically } from '../db/sync'
import { newId } from '../utils/id'
import { convertLatestOrNull, ratesRevision } from '../db/exchangeRates'
import { accountDelta } from '../utils/balanceHistory'
import { roundMoney } from '../utils/money'
import { sortByFamilyOrder } from '../utils/joinOrder'
import { ORDER_STEP, planOrder } from '../utils/reorder'
import { useAuthStore } from './auth'
import { useViewAsStore } from './viewAs'
import { useSettingsStore } from './settings'
import { useTransactionsStore } from './transactions'
import { useTemplatesStore } from './templates'
import { assertWritable } from './guards'
import { t } from '../i18n'
import type { Account, Transaction } from '../types/models'

export type NewAccountInput = Omit<Account, 'id' | 'createdAt' | 'order' | 'ownerId'>

/** Native-currency running balance for one account, from its transactions. */
export function computeAccountBalance(account: Account, transactions: Transaction[], asOf?: number): number {
  let balance = account.initialBalance
  for (const t of transactions) {
    if (asOf != null && t.date > asOf) continue
    balance += accountDelta(account.id, t)
  }
  // Back on the account's minor unit: summing in floating point leaves tails
  // (0,30 − 0,10 − 0,20 is −2.8e-17), which would read "-0 ₴" and count as
  // below zero.
  return roundMoney(balance, account.currency)
}

export const useAccountsStore = defineStore('accounts', () => {
  const authStore = useAuthStore()
  const viewAs = useViewAsStore()
  const collection = useSyncedCollection<Account>('accounts', async () => {
    // 'all' mode (viewAs.effectiveUid === null): every family member's
    // accounts, grouped by owner in the "View as" list's order (mine first,
    // then the others by when they joined). Reading db.users here too makes
    // the liveQuery re-sort once the family directory arrives or changes.
    if (viewAs.mode === 'all') {
      const rows = await db.accounts.toArray()
      const directory = await db.users.toArray()
      return sortByFamilyOrder(rows, authStore.uid, directory)
    }
    const rows = viewAs.effectiveUid ? await db.accounts.where('ownerId').equals(viewAs.effectiveUid).toArray() : []
    return rows.sort((a, b) => a.order - b.order)
  })

  function load(): Promise<void> {
    if (!authStore.uid) return Promise.resolve()
    return collection.load()
  }

  const active = computed(() => collection.all.value.filter((a) => !a.archived))
  const archived = computed(() => collection.all.value.filter((a) => a.archived))

  /**
   * The account a new operation starts on when nothing else suggests one: the
   * first regular one. The list's order is the user's own, so the very first
   * account may well be a savings one or a loan.
   */
  const defaultId = computed(() => (active.value.find((a) => a.type === 'regular') ?? active.value[0])?.id)

  async function add(input: NewAccountInput): Promise<Account> {
    assertWritable()
    const order = collection.all.value.length ? Math.max(...collection.all.value.map((a) => a.order)) + ORDER_STEP : 0
    // Defense-in-depth — AccountFormModal.vue already always sends a currency
    // (defaulting to the base one), same as the backend's own fallback (see
    // upsertAccount.js).
    const currency = input.currency || useSettingsStore().baseCurrency
    const account: Account = { ...input, currency, id: newId(), ownerId: authStore.uid!, order, createdAt: Date.now() }
    await collection.put(account)
    return account
  }

  /** Whether this account has ANY operation against it (as source or destination) — see the server-side twin in AccountModel/upsertAccount.js, which enforces this for real. */
  async function hasTransactions(id: string): Promise<boolean> {
    const ids = await db.transactions.where('accountId').equals(id).or('toAccountId').equals(id).primaryKeys()
    // One just deleted (still inside its undo window, see transactions.removeWithUndo) no longer counts.
    const hidden = useTransactionsStore().hiddenIds
    return ids.some((txId) => !hidden.has(txId))
  }

  async function update(id: string, patch: Partial<Account>): Promise<void> {
    assertWritable()
    const current = collection.all.value.find((a) => a.id === id)
    if (!current) return
    await collection.put({ ...current, ...patch })
  }

  async function setArchived(id: string, archivedValue: boolean): Promise<void> {
    await update(id, { archived: archivedValue })
  }

  /**
   * Saves a manual move: `ids` is the list as shown after it (one tab of the
   * Accounts page), `movedId` the account that moved. Reads the accounts from
   * Dexie rather than `collection.all`, which a second quick move could find
   * still without the first one.
   */
  async function reorder(ids: string[], movedId: string): Promise<void> {
    assertWritable()
    await atomically(async () => {
      const rows = await db.accounts.where('ownerId').equals(authStore.uid!).toArray()
      const byId = new Map(rows.map((a) => [a.id, a]))
      await collection.putManyLocal(planOrder(rows, ids, movedId).map(({ id, order }) => ({ ...byId.get(id)!, order })))
    })
  }

  /**
   * Hard delete — only for an account nobody has ever booked anything
   * against. Every operation on it counts toward some balance (a transfer
   * toward the account on its other side too, possibly another member's), so
   * deleting one that has any would either rewrite those balances or orphan
   * the operations; archive() or merge() is the way out for that one instead
   * (see AccountFormModal.vue's requestDelete). The server refuses it the
   * same way (the backend's sync/hooks/accounts.js beforeRemove), for an
   * operation this device hasn't pulled yet. Every recurring template on it
   * still goes along — not from here, but in the same step as the delete
   * itself (see db/sync/registry.ts's DELETE_CASCADES).
   */
  async function remove(id: string): Promise<void> {
    assertWritable()
    if (await hasTransactions(id)) throw new Error(t('errors.accountInUse'))
    await collection.removeLocal(id)
  }

  /**
   * Folds `sourceId` into `targetId` (both must share a currency — merging
   * across currencies would silently corrupt balance math) — for
   * consolidating accidental duplicate cards. `target.initialBalance`
   * absorbs `source.initialBalance` so its running balance ends up exactly
   * what the two used to add up to, and this profile's own
   * transactions/recurring templates pointing at source are repointed to
   * target. Only this profile's own rows are ever touched — a cross-profile
   * transfer some OTHER family member sent to this account isn't ours to
   * rewrite (the backend only accepts writes to records this profile owns),
   * which is exactly why source is deleted outright only once NOTHING in
   * the whole family still touches it (hasTransactions() is already
   * unfiltered by owner); otherwise it's archived instead, so it drops out
   * of pickers without leaving whoever's cross-profile transfer still
   * points at it dangling.
   */
  async function merge(sourceId: string, targetId: string): Promise<void> {
    assertWritable()
    if (sourceId === targetId) return
    const source = collection.all.value.find((a) => a.id === sourceId)
    const target = collection.all.value.find((a) => a.id === targetId)
    if (!source || !target) return
    if (source.currency !== target.currency) throw new Error(t('errors.mergeCurrencyMismatch'))

    const myUid = authStore.uid
    const transactions = useTransactionsStore()
    const templates = useTemplatesStore()
    // All of it or none: a merge cut short (a closed tab, storage running
    // out) and then run again would otherwise add source's initialBalance to
    // target a second time.
    await atomically(async () => {
      for (const tx of transactions.all.filter(
        (row) => row.ownerId === myUid && (row.accountId === sourceId || row.toAccountId === sourceId),
      )) {
        await transactions.update(tx.id, {
          ...(tx.accountId === sourceId ? { accountId: targetId } : {}),
          ...(tx.toAccountId === sourceId ? { toAccountId: targetId } : {}),
        })
      }
      for (const rec of templates.all.filter((row) => row.accountId === sourceId || row.toAccountId === sourceId)) {
        await templates.update(rec.id, {
          ...(rec.accountId === sourceId ? { accountId: targetId } : {}),
          ...(rec.toAccountId === sourceId ? { toAccountId: targetId } : {}),
        })
      }

      await update(targetId, { initialBalance: roundMoney(target.initialBalance + source.initialBalance, target.currency) })

      if (await hasTransactions(sourceId)) {
        await setArchived(sourceId, true)
      } else {
        await remove(sourceId)
      }
    })
  }

  function balanceOf(account: Account): number {
    const transactions = useTransactionsStore()
    return computeAccountBalance(account, transactions.forAccount(account.id))
  }

  /**
   * Sum of all `includeInTotal` account balances converted to `targetCurrency`
   * (the app's base currency, or a display-currency override).
   * Archiving an account only hides it from active pickers (account selects
   * when creating a transaction) — it's still real money, so it keeps
   * counting toward the total for as long as `includeInTotal` is set. Per
   * spec, this rollup always uses the LATEST rate (never the manually-edited
   * per-operation rate, and never a historical rate) — `asOf` only limits
   * which transactions count, not which rate is used. Pivots correctly
   * through UAH regardless of what `targetCurrency` is.
   */
  async function totalBalanceInBase(targetCurrency: string, asOf?: number): Promise<{ total: number; approximate: boolean }> {
    // Read before the first await, so a watchEffect calling this (TopHeader.vue,
    // OperationsDataView.vue) recomputes once today's rates replace the stored
    // day convertLatestOrNull answers with at first.
    void ratesRevision.value
    const transactions = useTransactionsStore()
    let total = 0
    // An account with no rate to the target on the device (offline on a new
    // device, a currency the API doesn't quote) still counts, at face value —
    // leaving it out would understate the total just as much — but the total
    // is then marked approximate rather than shown as exact.
    let approximate = false
    for (const account of collection.all.value) {
      if (!account.includeInTotal) continue
      const native = computeAccountBalance(account, transactions.forAccount(account.id), asOf)
      const converted = await convertLatestOrNull(native, account.currency, targetCurrency)
      if (converted == null && native !== 0) approximate = true
      total += converted ?? native
    }
    return { total: roundMoney(total, targetCurrency), approximate }
  }

  return {
    all: collection.all,
    loaded: collection.loaded,
    active,
    archived,
    defaultId,
    load,
    reset: collection.reset,
    isPending: collection.isPending,
    add,
    update,
    setArchived,
    reorder,
    remove,
    merge,
    hasTransactions,
    balanceOf,
    totalBalanceInBase,
  }
})

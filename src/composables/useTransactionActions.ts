import { nextTick } from 'vue'
import { useAllReceiptsStore } from '../stores/allReceipts'
import { usePopupsStore } from '../stores/popups'
import { useToastsStore } from '../stores/toasts'
import { UNDO_MS, useTransactionsStore } from '../stores/transactions'
import { exchangeOf, exchangeStartFrom } from '../utils/exchange'
import { duplicatePresetFrom } from '../utils/transactionDuplicate'
import { haptic } from '../utils/haptics'
import { t } from '../i18n'
import type { Transaction } from '../types/models'

/**
 * What can be done to one operation from more than one place: the shared
 * transaction form's own buttons (App.vue) and the long-press menu on an
 * operation row (OperationsDataView.vue). Each action takes the operation
 * itself, so neither caller depends on the other's popup state.
 */
export function useTransactionActions() {
  const popups = usePopupsStore()
  const toasts = useToastsStore()
  const transactions = useTransactionsStore()
  const allReceipts = useAllReceiptsStore()

  /**
   * Runs `open` once the popup that `close` shuts has fully flushed. Closing
   * one Modal and opening another synchronously (same tick) coalesces both
   * into a single Vue flush and can crash the patcher — see
   * OperationsDataView.vue's onReceiptPicked for the observed repro — and a
   * popup reopened in the same tick never sees its `open` prop change.
   */
  async function afterClose(close: () => void, open: () => void): Promise<void> {
    close()
    await nextTick()
    open()
  }

  function edit(tx: Transaction) {
    popups.openTransactionForm({ transaction: tx })
  }

  /** Opens the form as a new, unsaved copy, so date, amount or category can still change before it's saved. */
  function duplicate(tx: Transaction) {
    popups.openTransactionForm(duplicatePresetFrom(tx))
  }

  /** Whether the group `receiptId` is an exchange rather than a receipt (see utils/exchange.ts). */
  function isExchange(receiptId: string): boolean {
    return exchangeOf(allReceipts.byId(receiptId), transactions.all.filter((t) => t.receiptId === receiptId)) !== null
  }

  /** Opens a saved receipt, or exchange, for editing. */
  function openGroup(receiptId: string) {
    if (isExchange(receiptId)) popups.openExchange({ receiptId })
    else popups.openReceiptEdit({ receiptId })
  }

  /** Opens the receipt the operation belongs to, or starts a new one seeded with it (saved only on "Save"). */
  function addToReceipt(tx: Transaction) {
    if (tx.receiptId) openGroup(tx.receiptId)
    else popups.openReceiptEdit({ seedTransaction: tx })
  }

  /** Opens the exchange the transfer belongs to, or starts a new one with it. */
  function addToExchange(tx: Transaction) {
    if (tx.receiptId) openGroup(tx.receiptId)
    else popups.openExchange({ start: exchangeStartFrom(tx) })
  }

  /** Deletes at once as far as the screen goes, with "Undo" in a toast for UNDO_MS (see transactions.removeWithUndo). */
  function remove(tx: Transaction) {
    removeTogether([tx.id], t('transactions.deleted'))
  }

  /** The same for several operations that go, and come back, as one: an exchange's transfers. */
  function removeTogether(ids: string[], text: string) {
    for (const id of ids) transactions.removeWithUndo(id)
    haptic('warning')
    toasts.show({
      text,
      actionLabel: t('common.undo'),
      onAction: () => {
        for (const id of ids) transactions.undoRemove(id)
      },
      timeoutMs: UNDO_MS,
    })
  }

  return { afterClose, edit, duplicate, isExchange, openGroup, addToReceipt, addToExchange, remove, removeTogether }
}

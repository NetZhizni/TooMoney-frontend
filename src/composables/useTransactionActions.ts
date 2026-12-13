import { nextTick } from 'vue'
import { usePopupsStore } from '../stores/popups'
import { useToastsStore } from '../stores/toasts'
import { UNDO_MS, useTransactionsStore } from '../stores/transactions'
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

  /** Opens the receipt the operation belongs to, or starts a new one seeded with it (saved only on "Save"). */
  function addToReceipt(tx: Transaction) {
    popups.openReceiptEdit(tx.receiptId ? { receiptId: tx.receiptId } : { seedTransaction: tx })
  }

  /** Deletes at once as far as the screen goes, with "Undo" in a toast for UNDO_MS (see transactions.removeWithUndo). */
  function remove(tx: Transaction) {
    transactions.removeWithUndo(tx.id)
    haptic('warning')
    toasts.show({
      text: t('transactions.deleted'),
      actionLabel: t('common.undo'),
      onAction: () => transactions.undoRemove(tx.id),
      timeoutMs: UNDO_MS,
    })
  }

  return { afterClose, edit, duplicate, addToReceipt, remove }
}

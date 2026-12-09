import type { Transaction } from '../types/models'

/**
 * Number of transactions currently linked to a receipt, across the FULL
 * transaction list (not just whatever's visible in a filtered/period view) —
 * a receipt with only one linked item renders as a plain row rather than a
 * ReceiptGroupCard (see OperationsDataView.vue's groupByReceipt), so this is
 * what tells the difference between "already a real multi-item chek" and
 * "still just one operation with a receiptId sitting on it".
 */
export function receiptSize(all: Transaction[], receiptId: string): number {
  return all.filter((t) => t.receiptId === receiptId).length
}

/**
 * Whether a transaction is eligible to be merged into (or added onto) a
 * receipt: an already-grouped transaction only qualifies if its own receipt is
 * still "solo" (1 item) — a genuine 2+ chek already has its own UI for growing
 * it (ReceiptEditModal.vue's operation picker), so this here is only ever the
 * entry point into a BRAND NEW group. A transfer qualifies too: in a receipt
 * it's part of the payment — change handed back into another account, or a
 * part paid from one (see utils/receiptPayment.ts).
 */
export function isMergeable(all: Transaction[], t: Transaction): boolean {
  return !t.receiptId || receiptSize(all, t.receiptId) <= 1
}

export type MergeBlocker = 'tooFew' | 'noPurchase' | 'accountOrDay'

/**
 * Why these operations can't become one receipt, or null if they can. At
 * least one purchase (an expense or income) — the receipt takes its account;
 * every purchase on that one account, and everything on one calendar day, the
 * same invariant a scan applies to all of its drafts; and every transfer out
 * of that account (change) or into it (a part paid from elsewhere) — as many
 * as there are.
 */
export function mergeBlocker(selected: Transaction[]): MergeBlocker | null {
  if (selected.length < 2) return 'tooFew'
  const purchase = selected.find((t) => t.type !== 'transfer')
  if (!purchase) return 'noPurchase'
  const accountId = purchase.accountId
  const day = new Date(purchase.date).toDateString()
  const fits = (t: Transaction) =>
    new Date(t.date).toDateString() === day &&
    (t.type === 'transfer' ? t.accountId === accountId || t.toAccountId === accountId : t.accountId === accountId)
  return selected.every(fits) ? null : 'accountOrDay'
}

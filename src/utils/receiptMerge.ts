import { exchangeShape } from './exchange'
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

export type MergeBlocker = 'tooFew' | 'accountOrDay' | 'notExchange'

/** What the selected operations would make: transfers alone are an exchange (see utils/exchange.ts), anything with a purchase a receipt. */
export function mergeKind(selected: Transaction[]): 'receipt' | 'exchange' {
  return selected.length > 0 && selected.every((t) => t.type === 'transfer') ? 'exchange' : 'receipt'
}

/**
 * Why these operations can't become one group, or null if they can.
 * Everything has to be on one calendar day, the same invariant a scan applies
 * to all of its drafts. With a purchase (an expense or income) it's a
 * receipt, which takes the purchase's account: every purchase on that one
 * account, and every transfer out of it (change) or into it (a part paid from
 * elsewhere), as many as there are. Transfers alone are an exchange: all of
 * them into, or all out of, one account.
 */
export function mergeBlocker(selected: Transaction[]): MergeBlocker | null {
  if (selected.length < 2) return 'tooFew'
  const day = new Date(selected[0].date).toDateString()
  const sameDay = selected.every((t) => new Date(t.date).toDateString() === day)
  const purchase = selected.find((t) => t.type !== 'transfer')
  if (!purchase) return sameDay && exchangeShape(selected) ? null : 'notExchange'
  const accountId = purchase.accountId
  const fits = (t: Transaction) => (t.type === 'transfer' ? t.accountId === accountId || t.toAccountId === accountId : t.accountId === accountId)
  return sameDay && selected.every(fits) ? null : 'accountOrDay'
}

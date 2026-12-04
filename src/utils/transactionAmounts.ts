import { isCrossProfileTransfer } from './transferAnalytics'
import type { Transaction } from '../types/models'

/** `amount` in `currency` → the base currency, at the rate of `when`'s day (today's if omitted) — composables/useBaseCurrency.ts's `toBase`. */
export type ToBase = (amount: number, currency: string, when?: number) => number

/** `amount` in `from` → `to`, at the rate of `when`'s day (today's if omitted) — composables/useBaseCurrency.ts's `convert`. */
export type Convert = (amount: number, from: string, to: string, when?: number) => number

/**
 * The currency a transaction's (or recurring template's) `toAmount` is in —
 * see Transaction.toCurrency. `current` is the destination account's (a
 * transfer) or the category's (an expense/income) CURRENT currency, only
 * asked for when the record itself doesn't say: one from before toCurrency
 * existed, which always meant exactly that. `undefined` when there's no
 * `toAmount` at all.
 */
export function toAmountCurrency(
  t: { toAmount?: number | null; toCurrency?: string | null },
  current: () => string | undefined,
): string | undefined {
  if (t.toAmount == null) return undefined
  return t.toCurrency || current()
}

/**
 * The currency an expense/income's category side was recorded in: its
 * second amount's (`toCurrency`) when it has one, else the account's own —
 * a single-currency operation, recorded while the category was in that
 * currency (or before a second figure was ever asked for). What
 * TransactionFormModal.vue keeps showing an operation in when it's reopened
 * (edited, duplicated, or booked from a recurring template) unchanged, even
 * after its category has moved to another currency. `undefined` for a
 * transfer, and for a legacy second amount that doesn't say — that one
 * always meant the category's current currency.
 */
export function recordedCategorySideCurrency(t: {
  type: Transaction['type']
  currency: string
  toAmount?: number | null
  toCurrency?: string | null
}): string | undefined {
  if (t.type === 'transfer') return undefined
  return t.toAmount != null ? t.toCurrency || undefined : t.currency
}

/**
 * The figure an expense/income was recorded at on its category's side: its
 * second amount, in the currency recorded with it, when that's another
 * currency than the account's (the price paid abroad, say), else the
 * account-side amount. Always exact, never converted — what a category's
 * per-currency breakdown sums (see CategoryDetailModal.vue), next to its
 * total converted into the shown currency. `categoryCurrency` is only asked
 * for a legacy second amount that doesn't carry its own currency (see
 * toAmountCurrency).
 */
export function categorySideAmount(
  t: Transaction,
  categoryCurrency: () => string | undefined,
): { amount: number; currency: string } {
  const recorded = toAmountCurrency(t, categoryCurrency)
  if (t.toAmount != null && recorded && recorded !== t.currency) return { amount: Math.abs(t.toAmount), currency: recorded }
  return { amount: Math.abs(t.amount), currency: t.currency }
}

/**
 * Up to `limit` distinct currencies operations filed under `categoryId` were
 * recorded in on the category's side (see categorySideAmount), in the order
 * `transactions` come in — pass them newest first to get the most recently
 * used first. What TransactionFormModal.vue offers as quick currency choices
 * after the category's main one: a move or a trip shows up there by itself.
 */
export function recentCategorySideCurrencies(
  transactions: Transaction[],
  categoryId: string,
  categoryCurrency: () => string | undefined,
  limit = 3,
): string[] {
  const found: string[] = []
  if (!categoryId) return found
  for (const t of transactions) {
    if (t.type === 'transfer' || t.categoryId !== categoryId) continue
    const { currency } = categorySideAmount(t, categoryCurrency)
    if (!found.includes(currency)) found.push(currency)
    if (found.length >= limit) break
  }
  return found
}

/**
 * A transaction's signed amount in its OWN (`t.currency`) currency — the
 * native-currency counterpart of the old stored `baseAmount`, before any
 * base-currency conversion. `+` for income, `-` for expense, `0` for a
 * same-profile transfer (not a real expense/income), and for a cross-profile
 * transfer, signed from `viewerUid`'s perspective (negative if they sent it,
 * positive if they received it) — same convention `OverviewDataView.vue` and
 * `OperationsDataView.vue` already apply to `baseAmount`.
 */
export function nativeSignedAmount(t: Transaction, viewerUid: string | null): number {
  if (t.type === 'expense') return -t.amount
  if (t.type === 'income') return t.amount
  if (!isCrossProfileTransfer(t) || !viewerUid) return 0
  return t.amount * (t.ownerId === viewerUid ? -1 : 1)
}

/**
 * The "other side" of a two-currency operation: the exact amount recorded
 * for a cross-currency transfer's destination, or for an expense/income's
 * category (`toAmount`, collected by TransactionFormModal.vue's
 * isCrossCurrencyTransfer / isCrossCurrencyCategory), in the currency it was
 * recorded in (see toAmountCurrency). `null` when there isn't one
 * (same-currency operation, or a legacy row saved before this was tracked —
 * the `toAmount == null` guard: never fabricated by reusing the primary
 * amount under a different currency's label, which would silently imply a
 * false 1:1 parity). `destinationCurrency`/`categoryCurrency` are resolvers
 * the caller already has (account/category lookups differ per view), only
 * consulted for a record that doesn't carry its own `toCurrency`.
 */
export function otherCurrencyAmount(
  t: Transaction,
  destinationCurrency: (toAccountId: string | undefined) => string | undefined,
  categoryCurrency: (categoryId: string | undefined) => string | undefined,
): { amount: number; currency: string } | null {
  if (t.toAmount == null) return null
  const currency = toAmountCurrency(t, () =>
    t.type === 'transfer' ? destinationCurrency(t.toAccountId) : categoryCurrency(t.categoryId),
  )
  if (!currency || currency === t.currency) return null
  return { amount: t.toAmount, currency }
}

/**
 * A transaction's already-signed native amount, converted to
 * `targetCurrency` — EXACT when `targetCurrency` matches either the
 * transaction's own currency or its "other side" (see otherCurrencyAmount
 * above: a category's currency, or a transfer's destination), and only a
 * `toBase` conversion at the rate of `when` (the operation's own date) when
 * it matches neither. This is what switching "Показувати суми в…" should
 * do: prefer a figure someone actually entered/recorded over one re-derived
 * from a rate, whenever one exists in the currency now being shown.
 */
export function signedAmountInCurrency(
  signedAmount: number,
  currency: string,
  targetCurrency: string,
  other: { amount: number; currency: string } | null,
  toBase: ToBase,
  when: number,
): number {
  if (currency === targetCurrency) return signedAmount
  if (other && other.currency === targetCurrency) return Math.sign(signedAmount) * Math.abs(other.amount)
  return toBase(signedAmount, currency, when)
}

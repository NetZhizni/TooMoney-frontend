import { shareOut, toUnits } from './receiptSplit'
import { roundMoney, storedFractionDigits } from './money'
import { isCrossProfileTransfer } from './transferAnalytics'
import type { Receipt, Transaction } from '../types/models'

/**
 * A currency exchange settled in several amounts: 500 $ and 3000 ₴ in cash
 * and 1000 ₴ off a card, all for 550 €. It is stored as what moved the
 * money, one ordinary transfer per amount, grouped by a Receipt row (its
 * `receiptId`), so balances are exact and nothing counts as an expense or an
 * income. There's no field that says "exchange": it's a group with nothing
 * but transfers in it (see exchangeShape), and its total is their sum.
 *
 * Every transfer shares one account, the side that is a single amount:
 *   - `in`: several given for one received, all into the shared account;
 *   - `out`: one given for several received, all out of it.
 * The other account of each transfer, with its own amount, is a leg; the
 * part of the shared account's amount it stands for is the leg's share.
 */
export type ExchangeDirection = 'in' | 'out'

export interface ExchangeShape {
  sharedId: string
  direction: ExchangeDirection
}

/** How a list of operations makes up one exchange, or null if it doesn't: transfers only, all between the owner's own accounts, all into or all out of one of them. */
export function exchangeShape(list: Transaction[]): ExchangeShape | null {
  const first = list[0]
  if (!first || list.some((t) => t.type !== 'transfer' || !t.toAccountId || isCrossProfileTransfer(t))) return null
  if (list.every((t) => t.toAccountId === first.toAccountId)) return { sharedId: first.toAccountId!, direction: 'in' }
  if (list.every((t) => t.accountId === first.accountId)) return { sharedId: first.accountId, direction: 'out' }
  return null
}

/**
 * The same for a saved group. One with a TOTAL or a charge is a receipt that
 * has only its payment's transfers left (its purchases were taken out), not
 * an exchange.
 */
export function exchangeOf(receipt: Receipt | null | undefined, list: Transaction[]): ExchangeShape | null {
  if (receipt && (receipt.total != null || receipt.chargedAmount != null)) return null
  return exchangeShape(list)
}

/** The order an exchange's transfers were entered in: they're saved together, and their ids (UUIDv7) keep the order within a millisecond. */
export function inEntryOrder(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
}

export interface ExchangeLeg {
  accountId: string
  amount: number // in that account's currency
  share: number // the part of the shared account's amount it stands for
}

/** One transfer as a leg of the exchange. A legacy cross-currency transfer without a second amount counts at its only one, as in the balances. */
export function exchangeLeg(t: Transaction, direction: ExchangeDirection): ExchangeLeg {
  return direction === 'in'
    ? { accountId: t.accountId, amount: t.amount, share: t.toAmount ?? t.amount }
    : { accountId: t.toAccountId ?? '', amount: t.toAmount ?? t.amount, share: t.amount }
}

/** The transfer that stores a leg: the inverse of exchangeLeg. A second amount only across currencies, as on any transfer. */
export function transferSides(
  direction: ExchangeDirection,
  shared: { accountId: string; currency: string },
  leg: { accountId: string; currency: string; amount: number },
  share: number,
): Pick<Transaction, 'accountId' | 'toAccountId' | 'amount' | 'currency' | 'toAmount' | 'toCurrency'> {
  const cross = leg.currency !== shared.currency
  return direction === 'in'
    ? {
        accountId: leg.accountId,
        toAccountId: shared.accountId,
        amount: leg.amount,
        currency: leg.currency,
        toAmount: cross ? share : undefined,
        toCurrency: cross ? shared.currency : null,
      }
    : {
        accountId: shared.accountId,
        toAccountId: leg.accountId,
        amount: share,
        currency: shared.currency,
        toAmount: cross ? leg.amount : undefined,
        toCurrency: cross ? leg.currency : null,
      }
}

/** What a new exchange starts from: a transfer already saved (`txId`), which joins it, or one still being entered. */
export interface ExchangeStart {
  txId: string | null
  accountId: string
  toAccountId: string
  amount: number | null
  toAmount: number | null
  date: number
}

export function exchangeStartFrom(t: Transaction): ExchangeStart {
  return { txId: t.id, accountId: t.accountId, toAccountId: t.toAccountId ?? '', amount: t.amount, toAmount: t.toAmount ?? t.amount, date: t.date }
}

export interface SplitLeg {
  currency: string
  amount: number
  // Units of the shared currency per unit of the leg's: the deal's own, for a
  // leg already saved, else the day's. Null when there's none.
  rate: number | null
  // The share as corrected by hand, null while it's worked out.
  entered: number | null
}

export type ExchangeProblem = 'noRate' | 'mismatch'

export interface ExchangeSplit {
  shares: (number | null)[]
  problem: ExchangeProblem | null
}

// Weights are compared as whole ten-thousandths of the shared currency.
const WEIGHT_SCALE = 10_000

/**
 * Divides the exchange's single amount between its legs. A leg in the shared
 * currency itself is worth exactly its amount, and one corrected by hand
 * what was entered; the rest divide what's left in proportion to their worth
 * at `rate`, to the cent (shareOut), so the shares always add up to `total`.
 * The total is the real figure; only its division between the legs rests on
 * a rate, and with a single leg to work out, or legs all in one currency,
 * not even that.
 */
export function splitExchange(total: number, sharedCurrency: string, legs: SplitLeg[]): ExchangeSplit {
  const shares = legs.map((leg) => (leg.currency === sharedCurrency ? leg.amount : leg.entered))
  const open = legs.flatMap((_, i) => (shares[i] == null ? [i] : []))
  const left = roundMoney(total - shares.reduce<number>((sum, share) => sum + (share ?? 0), 0), sharedCurrency)

  if (!open.length) return { shares, problem: left === 0 ? null : 'mismatch' }
  if (!(left > 0)) return { shares, problem: 'mismatch' }
  if (open.length === 1) {
    shares[open[0]] = left
    return { shares, problem: null }
  }

  const oneCurrency = open.every((i) => legs[i].currency === legs[open[0]].currency)
  const rated = open.every((i) => legs[i].rate != null)
  if (!rated && !oneCurrency) return { shares, problem: 'noRate' }
  const scale = 10 ** storedFractionDigits(sharedCurrency)
  const weights = open.map((i) => toUnits(legs[i].amount * (rated ? legs[i].rate! : 1), WEIGHT_SCALE))
  const parts = shareOut(toUnits(left, scale), weights)
  open.forEach((i, n) => (shares[i] = Number(parts[n]) / scale))
  return { shares, problem: open.every((i) => shares[i]! > 0) ? null : 'mismatch' }
}

export interface Money {
  amount: number
  currency: string
}

/** What `amounts` come to in `currency` at `rateOf`'s rates, or null when one of them has none. */
export function worthIn(amounts: Money[], currency: string, rateOf: (from: string, to: string) => number | null): number | null {
  let sum = 0
  for (const { amount, currency: from } of amounts) {
    const rate = from === currency ? 1 : rateOf(from, currency)
    if (rate == null) return null
    sum += amount * rate
  }
  return sum
}

/**
 * How much more (or less) was received than the day's rate would have given
 * for what was given, in percent. Null when nobody could tell: no rate, an
 * empty side, or no currency exchanged at all.
 */
export function exchangeGain(given: Money[], received: Money[], currency: string, rateOf: (from: string, to: string) => number | null): number | null {
  if ([...given, ...received].every((m) => m.currency === currency)) return null
  const gave = worthIn(given, currency, rateOf)
  const got = worthIn(received, currency, rateOf)
  if (gave == null || got == null || !(gave > 0) || !(got > 0)) return null
  return (got / gave - 1) * 100
}

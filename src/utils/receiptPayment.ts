import { roundToCurrency } from './receiptSplit'

/**
 * How a receipt was paid, beyond its paying account: more accounts, each a
 * transfer kept in the receipt next to its operations. `out` is change handed
 * back into another account (main → it); `in` is a part paid from another
 * account (it → main): store bonuses, a second card, a gift card. Two kinds
 * of change are two `out` legs.
 *
 * The receipt's operations are all on the paying account, so they add up to
 * the purchase's cost there (C); the account's actual outflow (P, what the
 * bank charged or the cash handed over) is that plus the change, less what
 * the other accounts paid: P = C + Σ out − Σ in, each leg at its worth in the
 * paying account's currency. Nothing of this is stored but the transfers and
 * Receipt.chargedAmount (= C): P is derived again on reopening.
 */
export type LegDirection = 'out' | 'in'

/** +1 for change (it adds to what left the account), −1 for a part paid from elsewhere. */
export function legSign(direction: LegDirection): number {
  return direction === 'out' ? 1 : -1
}

export interface LegInput {
  direction: LegDirection
  currency: string // the other account's
  amount: number // in that currency
  // Its worth in the paying account's currency, for a leg in neither that
  // currency nor the receipt's: entered, or estimated at the day's rate. Null
  // while unknown. Not read for the other two kinds — it's the amount itself
  // in the account's currency, and at the deal's rate in the receipt's.
  worth: number | null
}

export interface PaymentInput {
  accountCurrency: string
  receiptCurrency: string
  // TOTAL in the receipt's currency (or its lines, without one).
  total: number
  legs: LegInput[]
  // Paid in another currency: the account's actual outflow, when known
  // (entered or printed). Null: estimate from `marketRate` instead.
  paid: number | null
  // The day's rate, account units per receipt unit — for the estimate.
  marketRate: number | null
  // Paid in the account's own currency: the operations' own net.
  cost: number | null
}

export interface PaymentResult {
  cost: number | null // C — what the purchase cost the paying account
  paid: number | null // P — what actually left it
  rate: number | null // the deal's rate, account units per receipt unit (another currency only)
  worths: (number | null)[] // each leg in the account's currency
  // The figures can't be right: the change comes to more than was handed
  // over, or the parts paid elsewhere to more than the purchase.
  invalid: boolean
}

/**
 * Works out C, P and every leg's worth from what's known. In the account's
 * own currency C is the operations, so P follows. In another, P (or, until
 * it's entered, the day's rate) fixes the deal's rate r — and a leg in the
 * receipt's currency is worth its amount at r too, so with K the known legs
 * and R the receipt-currency ones (signed): P = r·total + K + r·R, i.e.
 * r = (P − K) / (total + R). Rounded legs are taken off P to get C, so C and
 * the transfers add back up to P exactly.
 */
export function settlePayment(input: PaymentInput): PaymentResult {
  const ac = input.accountCurrency
  const rc = input.receiptCurrency
  const foreign = rc !== ac
  const known = input.legs.map((leg) => (leg.currency === ac ? leg.amount : foreign && leg.currency === rc ? null : leg.worth))
  const isReceiptLeg = (i: number) => foreign && input.legs[i].currency === rc
  const unknownWorth = input.legs.some((_, i) => !isReceiptLeg(i) && known[i] == null)
  const knownSum = input.legs.reduce((s, leg, i) => (isReceiptLeg(i) ? s : s + legSign(leg.direction) * (known[i] ?? 0)), 0)
  const none: PaymentResult = { cost: null, paid: null, rate: null, worths: known, invalid: false }

  if (!foreign) {
    const cost = input.cost
    if (cost == null) return none
    const paid = unknownWorth ? null : roundToCurrency(cost + knownSum, ac)
    return { cost, paid, rate: null, worths: known, invalid: paid != null && paid < 0 }
  }

  const receiptSum = input.legs.reduce((s, leg, i) => (isReceiptLeg(i) ? s + legSign(leg.direction) * leg.amount : s), 0)
  const atRate = (rate: number) => known.map((w, i) => (isReceiptLeg(i) ? roundToCurrency(input.legs[i].amount * rate, ac) : w))
  const signedSum = (worths: (number | null)[]) => input.legs.reduce((s, leg, i) => s + legSign(leg.direction) * (worths[i] ?? 0), 0)

  if (input.paid == null) {
    // The estimate: the purchase at the day's rate, and P from it.
    const rate = input.marketRate
    if (rate == null || !(input.total > 0)) return none
    const cost = roundToCurrency(input.total * rate, ac)
    const worths = atRate(rate)
    const paid = unknownWorth ? null : roundToCurrency(cost + signedSum(worths), ac)
    return { cost, paid, rate, worths, invalid: paid != null && paid < 0 }
  }

  if (unknownWorth) return { ...none, paid: input.paid }
  const denominator = input.total + receiptSum
  const rate = denominator > 0 ? (input.paid - knownSum) / denominator : 0
  if (!(rate > 0)) return { ...none, paid: input.paid, invalid: true }
  const worths = atRate(rate)
  const cost = roundToCurrency(input.paid - signedSum(worths), ac)
  if (!(cost > 0)) return { ...none, paid: input.paid, invalid: true }
  return { cost, paid: input.paid, rate, worths, invalid: false }
}

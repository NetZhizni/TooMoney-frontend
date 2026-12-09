// Splitting what a card was actually charged across the lines of a receipt
// paid in another currency (a 120.23 lei receipt, 1113.55 ₴ off a hryvnia
// card). Each line becomes an operation that knows both figures: its own
// price in the receipt's currency and its share of the charge in the
// account's. No rate is ever stored — the effective one is just
// charged / total, read off the two real figures. Pure, no Vue or Dexie.

const fractionDigitsCache = new Map<string, number>()

/** How many digits after the point an amount in `currency` is kept to: 2 for most, 0 for JPY. */
export function currencyFractionDigits(currency: string): number {
  let digits = fractionDigitsCache.get(currency)
  if (digits === undefined) {
    try {
      digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    } catch {
      digits = 2 // not a code Intl knows: cents, like most currencies
    }
    fractionDigitsCache.set(currency, digits)
  }
  return digits
}

/** `amount` rounded to the minor unit of `currency` (cents, or whole yen). */
export function roundToCurrency(amount: number, currency: string): number {
  const scale = 10 ** currencyFractionDigits(currency)
  return Math.round(amount * scale) / scale
}

// Receipt-side figures are compared as integers in ten-thousandths: finer
// than any currency's minor unit, so a line like 5.89 is exact.
const LINE_SCALE = 10_000

function toUnits(value: number, scale: number): bigint {
  return BigInt(Math.round(value * scale))
}

/** `n / d` rounded down, with its remainder in [0, d) — BigInt division truncates toward zero instead. */
function floorDiv(n: bigint, d: bigint): [bigint, bigint] {
  let q = n / d
  let r = n % d
  if (r < 0n) {
    q -= 1n
    r += d
  }
  return [q, r]
}

/**
 * Splits `charged` (in the account's currency) across a receipt's `lines`
 * (in the receipt's currency; a refund is negative) in proportion to each
 * line's price, by the largest remainder method in the account currency's
 * minor units: every share is rounded down, then the cents left over go to
 * the lines that lost the most to rounding. The shares plus `unallocated`
 * always add up to `charged` exactly.
 *
 * The divisor is the receipt's TOTAL, not the sum of the lines, so a line
 * that isn't there never makes the others dearer:
 *   - `excluded` — lines left out on purpose (skipped by the user). Each one
 *     is still a row of the split, so the shares of the rest come out
 *     exactly as they would with it included; its share goes to
 *     `unallocated`.
 *   - Whatever `receiptTotal` has beyond every line (a line the scan
 *     missed) is one more row, also going to `unallocated`.
 * Lines adding up to MORE than the total (a discount printed only on the
 * total, say) are scaled down to it instead — there's nothing to leave
 * unallocated then, and the shares still add up to `charged`.
 */
export function splitCharged(
  lines: number[],
  receiptTotal: number,
  charged: number,
  accountCurrency: string,
  excluded: number[] = [],
): { shares: number[]; unallocated: number } {
  const scale = 10 ** currencyFractionDigits(accountCurrency)
  const chargedMinor = toUnits(charged, scale)
  const lineUnits = lines.map((line) => toUnits(line, LINE_SCALE))
  const excludedUnits = excluded.map((line) => toUnits(line, LINE_SCALE))
  const listed = [...lineUnits, ...excludedUnits].reduce((sum, units) => sum + units, 0n)
  const gap = toUnits(receiptTotal, LINE_SCALE) - listed
  const rows = [...lineUnits, ...excludedUnits, gap > 0n ? gap : 0n]
  const divisor = rows.reduce((sum, units) => sum + units, 0n)

  if (divisor <= 0n) {
    return { shares: lines.map(() => 0), unallocated: Number(chargedMinor) / scale }
  }

  const floors: bigint[] = []
  const remainders: bigint[] = []
  for (const units of rows) {
    const [q, r] = floorDiv(units * chargedMinor, divisor)
    floors.push(q)
    remainders.push(r)
  }
  // The rows add up to `divisor`, so their exact shares add up to
  // `chargedMinor`, and rounding each one down leaves fewer cents short
  // than there are rows.
  let leftover = Number(chargedMinor - floors.reduce((sum, q) => sum + q, 0n))
  const byRemainder = rows
    .map((_, i) => i)
    .sort((a, b) => (remainders[b] > remainders[a] ? 1 : remainders[b] < remainders[a] ? -1 : a - b))
  for (const i of byRemainder) {
    if (leftover <= 0) break
    floors[i] += 1n
    leftover--
  }

  const sharesMinor = floors.slice(0, lines.length)
  const allocated = sharesMinor.reduce((sum, q) => sum + q, 0n)
  return {
    shares: sharesMinor.map((q) => Number(q) / scale),
    unallocated: Number(chargedMinor - allocated) / scale,
  }
}

/** Account-currency units per one unit of the receipt's currency, as actually charged — `null` until both figures are there. */
export function effectiveRate(charged: number | null | undefined, total: number | null | undefined): number | null {
  if (charged == null || total == null || !(total > 0) || !(charged > 0)) return null
  return charged / total
}

/** How far `effective` is above (or below) `market`, in percent — the bank's markup on the day's rate. */
export function markupPercent(effective: number, market: number): number {
  return (effective / market - 1) * 100
}

/** The part of an operation that counts toward a receipt: its amount, and its line in the receipt's currency when it has one. */
export interface ReceiptPart {
  type: 'expense' | 'income' | 'transfer'
  amount: number
  currency: string
  toAmount?: number | null
  toCurrency?: string | null
}

/**
 * What a saved receipt is still missing: its TOTAL (and, paid in another
 * currency, what was charged) less what its operations add up to — never
 * stored, always counted from the operations themselves. `account` is in
 * the paying account's currency, `receipt` in the receipt's (`null` when an
 * operation's line in it isn't known). `null` for a receipt with no TOTAL
 * (put together by hand), or paid in another currency with no charged
 * amount to compare against. A refund counts against the rest; a transfer
 * (the change, see Receipt) not at all.
 */
export function receiptShortfall(
  receipt: { currency: string | null; total?: number | null; chargedAmount?: number | null },
  accountCurrency: string,
  parts: ReceiptPart[],
): { account: number; receipt: number | null } | null {
  if (receipt.total == null) return null
  const receiptCurrency = receipt.currency || accountCurrency
  const sameCurrency = receiptCurrency === accountCurrency
  const owed = sameCurrency ? receipt.total : receipt.chargedAmount
  if (owed == null) return null

  let accountSum = 0
  let receiptSum: number | null = 0
  for (const part of parts) {
    if (part.type === 'transfer') continue
    const sign = part.type === 'income' ? -1 : 1
    accountSum += sign * part.amount
    if (receiptSum === null) continue
    if (part.currency === receiptCurrency && part.toAmount == null) receiptSum += sign * part.amount
    else if (part.toAmount != null && part.toCurrency === receiptCurrency) receiptSum += sign * part.toAmount
    else receiptSum = null
  }
  return {
    account: roundToCurrency(owed - accountSum, accountCurrency),
    receipt: receiptSum === null ? null : roundToCurrency(receipt.total - receiptSum, receiptCurrency),
  }
}

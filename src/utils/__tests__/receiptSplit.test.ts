import { describe, expect, it } from 'vitest'
import { currencyFractionDigits, effectiveRate, markupPercent, receiptShortfall, splitCharged } from '../receiptSplit'

// The Kaufland (Brașov) receipt from docs/plans/receipt-foreign-currency.md:
// 120.23 lei, paid with a hryvnia card that was charged 1113.55 ₴.
const LINES = [5.89, 9.94, 17.9, 7.5, 4.75, 11.39, 8.12, 5.0, 1.96, 0.22, 4.79, 25.26, 6.7, 10.81]
const SHARES = [54.55, 92.06, 165.79, 69.46, 43.99, 105.49, 75.21, 46.31, 18.15, 2.04, 44.37, 233.95, 62.06, 100.12]
const TOTAL = 120.23
const CHARGED = 1113.55

const sum = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100

describe('splitCharged', () => {
  it('splits the Kaufland receipt into the shares from the plan, adding up to the charge', () => {
    const { shares, unallocated } = splitCharged(LINES, TOTAL, CHARGED, 'UAH')
    expect(shares).toEqual(SHARES)
    expect(unallocated).toBe(0)
    expect(sum(shares)).toBe(CHARGED)
  })

  it('leaves skipped lines unallocated without changing anyone else’s share', () => {
    // Skip the olives (4.79) and the jamón (25.26).
    const skipped = [10, 11]
    const kept = LINES.filter((_, i) => !skipped.includes(i))
    const { shares, unallocated } = splitCharged(kept, TOTAL, CHARGED, 'UAH', skipped.map((i) => LINES[i]))
    expect(shares).toEqual(SHARES.filter((_, i) => !skipped.includes(i)))
    expect(unallocated).toBe(sum(skipped.map((i) => SHARES[i])))
    expect(sum([...shares, unallocated])).toBe(CHARGED)
  })

  it('sends a line the scan missed (lines short of TOTAL) to unallocated', () => {
    const missing = LINES.slice(0, -1) // the bacon (10.81) never made it off the photo
    const { shares, unallocated } = splitCharged(missing, TOTAL, CHARGED, 'UAH')
    expect(shares).toEqual(SHARES.slice(0, -1))
    expect(unallocated).toBe(SHARES.at(-1))
  })

  it('scales lines adding up to more than TOTAL down to it, leaving nothing unallocated', () => {
    const { shares, unallocated } = splitCharged([60, 60], 100, 500, 'UAH')
    expect(shares).toEqual([250, 250])
    expect(unallocated).toBe(0)
  })

  it('keeps whole units for a currency without minor ones (JPY)', () => {
    const { shares, unallocated } = splitCharged([10, 10, 10], 30, 1000, 'JPY')
    expect(shares.every(Number.isInteger)).toBe(true)
    expect(sum(shares)).toBe(1000)
    expect(unallocated).toBe(0)
  })

  it('takes a refund line off the rest', () => {
    const { shares, unallocated } = splitCharged([50, 30, -20], 60, 300, 'UAH')
    expect(shares).toEqual([250, 150, -100])
    expect(unallocated).toBe(0)
  })

  it('gives back the lines themselves when nothing was converted', () => {
    const { shares, unallocated } = splitCharged(LINES, TOTAL, TOTAL, 'RON')
    expect(shares).toEqual(LINES)
    expect(unallocated).toBe(0)
  })

  it('leaves everything unallocated when there is nothing to split by', () => {
    expect(splitCharged([], 0, 100, 'UAH')).toEqual({ shares: [], unallocated: 100 })
  })
})

describe('rates', () => {
  it('reads the effective rate off the two figures, never stored', () => {
    expect(effectiveRate(CHARGED, TOTAL)).toBeCloseTo(9.2618, 4)
    expect(effectiveRate(null, TOTAL)).toBeNull()
    expect(effectiveRate(CHARGED, 0)).toBeNull()
  })

  it('shows the bank’s markup over the day’s rate', () => {
    expect(markupPercent(9.2618, 9.1)).toBeCloseTo(1.78, 2)
  })

  it('knows minor units per currency', () => {
    expect(currencyFractionDigits('UAH')).toBe(2)
    expect(currencyFractionDigits('JPY')).toBe(0)
    expect(currencyFractionDigits('NOT')).toBe(2)
  })
})

describe('receiptShortfall', () => {
  const expense = (amount: number, toAmount?: number) => ({
    type: 'expense' as const,
    amount,
    currency: 'UAH',
    toAmount,
    toCurrency: toAmount != null ? 'RON' : undefined,
  })

  it('is what the charge still has beyond the operations, on both sides', () => {
    const receipt = { currency: 'RON', total: TOTAL, chargedAmount: CHARGED }
    const parts = SHARES.map((share, i) => expense(share, LINES[i])).filter((_, i) => i !== 11)
    expect(receiptShortfall(receipt, 'UAH', parts)).toEqual({ account: 233.95, receipt: 25.26 })
  })

  it('compares against TOTAL itself when nothing was converted', () => {
    const receipt = { currency: 'UAH', total: 300, chargedAmount: null }
    expect(receiptShortfall(receipt, 'UAH', [{ type: 'expense', amount: 200, currency: 'UAH' }])).toEqual({ account: 100, receipt: 100 })
  })

  it('has nothing to say without a TOTAL, or without a charge to compare in another currency', () => {
    expect(receiptShortfall({ currency: 'UAH', total: null }, 'UAH', [])).toBeNull()
    expect(receiptShortfall({ currency: 'RON', total: 10, chargedAmount: null }, 'UAH', [])).toBeNull()
  })

  it('does not know the receipt side for an operation without its line', () => {
    const receipt = { currency: 'RON', total: 10, chargedAmount: 100 }
    expect(receiptShortfall(receipt, 'UAH', [expense(50)])).toEqual({ account: 50, receipt: null })
  })

  it('counts a refund against the rest and ignores the change', () => {
    const receipt = { currency: 'UAH', total: 80, chargedAmount: null }
    const parts = [
      { type: 'expense' as const, amount: 100, currency: 'UAH' },
      { type: 'income' as const, amount: 20, currency: 'UAH' },
      { type: 'transfer' as const, amount: 50, currency: 'UAH' },
    ]
    expect(receiptShortfall(receipt, 'UAH', parts)).toEqual({ account: 0, receipt: 0 })
  })
})

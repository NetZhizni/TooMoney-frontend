import { describe, expect, test, vi } from 'vitest'
import { budgetAmountIn, budgetJustExceeded, budgetRowsInPeriod, categoryBudgetIn, categorySpent, sharedBudgetCurrency, type BudgetDisplayPeriod } from '../budget'
import type { Budget } from '../../types/models'

// Today's rates, in hryvnias per unit.
const UAH_PER: Record<string, number> = { UAH: 1, EUR: 45, USD: 41 }
const convert = vi.fn((amount: number, from: string, to: string) => (amount * UAH_PER[from]) / UAH_PER[to])

const row = (month: string, amount: number, currency: string, overrides: Partial<Budget> = {}): Budget => ({
  id: `${month}-${currency}-${amount}`,
  ownerId: 'u1',
  categoryId: 'travel',
  amount,
  currency,
  period: 'monthly',
  month,
  createdAt: 0,
  ...overrides,
})

const day = (year: number, month: number, d: number, end = false) =>
  end ? new Date(year, month - 1, d, 23, 59, 59, 999).getTime() : new Date(year, month - 1, d).getTime()

const monthView = (year: number, month: number): BudgetDisplayPeriod => ({
  granularity: 'month',
  year,
  start: day(year, month, 1),
  end: day(year, month + 1, 0, true),
})
// Mon 28 Sep – Sun 4 Oct 2026: 3 days of September (of 30), 4 of October (of 31).
const weekAcrossMonths: BudgetDisplayPeriod = { granularity: 'week', year: 2026, start: day(2026, 9, 28), end: day(2026, 10, 4, true) }

describe('budgetAmountIn', () => {
  test('as set in its own currency, without asking for a rate', () => {
    convert.mockClear()
    expect(budgetAmountIn(row('2026-10', 500, 'EUR'), 'EUR', convert)).toBe(500)
    expect(convert).not.toHaveBeenCalled()
  })

  test('converted at the rate given, rounded to cents', () => {
    expect(budgetAmountIn(row('2026-10', 100, 'UAH'), 'USD', convert)).toBe(2.44)
  })
})

describe('sharedBudgetCurrency', () => {
  test('the currency every row was set in', () => {
    expect(sharedBudgetCurrency([row('2026-09', 500, 'EUR'), row('2026-10', 400, 'EUR')], 'UAH')).toBe('EUR')
  })

  test('the fallback when the rows differ, or there are none', () => {
    expect(sharedBudgetCurrency([row('2026-09', 500, 'EUR'), row('2026-10', 20000, 'UAH')], 'USD')).toBe('USD')
    expect(sharedBudgetCurrency([], 'UAH')).toBe('UAH')
  })

  test('the fallback for a row with no currency', () => {
    expect(sharedBudgetCurrency([row('2026-10', 500, '')], 'UAH')).toBe('UAH')
  })
})

describe('budgetRowsInPeriod', () => {
  const rows = [row('2025-12', 1, 'EUR'), row('2026-09', 2, 'EUR'), row('2026-10', 3, 'UAH'), row('2026-11', 4, 'EUR')]

  test('the month shown', () => {
    expect(budgetRowsInPeriod(rows, monthView(2026, 10)).map((b) => b.amount)).toEqual([3])
  })

  test('both months a week crosses', () => {
    expect(budgetRowsInPeriod(rows, weekAcrossMonths).map((b) => b.amount)).toEqual([2, 3])
  })

  test("every month of the year shown, and every one for 'all'", () => {
    expect(budgetRowsInPeriod(rows, { granularity: 'year', year: 2026, start: 0, end: 0 }).map((b) => b.amount)).toEqual([2, 3, 4])
    expect(budgetRowsInPeriod(rows, { granularity: 'all', year: 2026, start: 0, end: 0 })).toHaveLength(4)
  })
})

describe('categoryBudgetIn', () => {
  test('a month in its own currency stays exact', () => {
    expect(categoryBudgetIn([row('2026-10', 500, 'EUR')], monthView(2026, 10), 'EUR', convert)).toBe(500)
  })

  test('the same month in the shown currency, at the rate', () => {
    expect(categoryBudgetIn([row('2026-10', 500, 'EUR')], monthView(2026, 10), 'UAH', convert)).toBe(22500)
  })

  test("sums every family member's row for the month, each converted from its own currency", () => {
    const rows = [row('2026-10', 500, 'EUR'), row('2026-10', 4500, 'UAH', { ownerId: 'u2' })]
    expect(categoryBudgetIn(rows, monthView(2026, 10), 'EUR', convert)).toBe(600)
  })

  test("a week across two months takes each month's days' share", () => {
    const rows = [row('2026-09', 300, 'EUR'), row('2026-10', 310, 'EUR')]
    expect(categoryBudgetIn(rows, weekAcrossMonths, 'EUR', convert)).toBeCloseTo((300 * 3) / 30 + (310 * 4) / 31)
  })

  test('a year sums only its own months', () => {
    const rows = [row('2025-12', 1000, 'EUR'), row('2026-01', 100, 'EUR'), row('2026-06', 4500, 'UAH')]
    expect(categoryBudgetIn(rows, { granularity: 'year', year: 2026, start: 0, end: 0 }, 'EUR', convert)).toBe(200)
  })
})

describe('categorySpent', () => {
  type Tx = { categoryId?: string; subcategoryId?: string | null; amount: number; currency: string }
  const tx = (categoryId: string | undefined, amount: number, currency = 'UAH', subcategoryId: string | null = null): Tx => ({ categoryId, subcategoryId, amount, currency })
  const inUah = (t: Tx) => convert(t.amount, t.currency, 'UAH')

  test('sums the category and its subcategories, each in the budget currency', () => {
    const txs = [tx('food', 100), tx('food', 2, 'EUR', 'groceries'), tx('travel', 500), tx(undefined, 70)]
    expect(categorySpent(txs, new Set(['food', 'groceries']), inUah)).toBe(190)
  })

  test('a subcategory outside the set is not counted, even under a counted parent', () => {
    const txs = [tx('food', 100), tx('food', 40, 'UAH', 'cafes')]
    expect(categorySpent(txs, new Set(['food']), inUah)).toBe(100)
  })

  test('nothing filed there spends nothing', () => {
    expect(categorySpent([], new Set(['food']), inUah)).toBe(0)
    expect(categorySpent([tx('travel', 10)], new Set(['food']), inUah)).toBe(0)
  })
})

describe('budgetJustExceeded', () => {
  test('the overspend when this save went past the budget', () => {
    expect(budgetJustExceeded(900, 1320, 1000)).toBe(320)
  })

  test('reaching the budget exactly is not over it', () => {
    expect(budgetJustExceeded(900, 1000, 1000)).toBeNull()
    expect(budgetJustExceeded(0.1 + 0.2, 1000.0000001, 1000)).toBeNull()
  })

  test('already over before, or still within: no warning', () => {
    expect(budgetJustExceeded(1001, 1200, 1000)).toBeNull()
    expect(budgetJustExceeded(100, 999.99, 1000)).toBeNull()
  })

  test('from exactly the budget to past it is a crossing', () => {
    expect(budgetJustExceeded(1000, 1000.5, 1000)).toBe(0.5)
  })

  test('no budget, no warning', () => {
    expect(budgetJustExceeded(0, 500, 0)).toBeNull()
  })
})

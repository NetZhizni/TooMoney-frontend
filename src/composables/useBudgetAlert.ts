import { useBudgetsStore } from '../stores/budgets'
import { useCategoriesStore } from '../stores/categories'
import { useAmountInBase } from './useAmountInBase'
import { budgetJustExceeded, budgetRowsInPeriod, categoryBudgetIn, categorySpent, sharedBudgetCurrency, type BudgetDisplayPeriod } from '../utils/budget'
import { endOfMonth, startOfMonth } from '../utils/format'
import type { Category, Transaction } from '../types/models'

export interface BudgetOverrun {
  category: Category
  /** How far over the budget, in `currency` (the budget's own, see sharedBudgetCurrency). */
  over: number
  currency: string
  /** The month whose budget it went past (0-indexed month, as stores/period.ts's `set` takes it). */
  year: number
  month: number
}

/**
 * Whether a save just took an expense category past its budget for the
 * operation's month, measured the way the Budget page measures it (see
 * useCategoryBudgets): in the budget's own currency, the category and its
 * subcategories rolled up.
 */
export function useBudgetAlert() {
  const amounts = useAmountInBase()
  const budgets = useBudgetsStore()
  const categories = useCategoriesStore()

  /**
   * `before` is the operations as they were before the save. The save isn't
   * in them yet (the liveQuery brings it a moment later), so the "after" side
   * is them with `saved` put in place of its old version, if it had one.
   */
  function overrun(saved: Transaction, before: readonly Transaction[]): BudgetOverrun | null {
    if (saved.type !== 'expense' || !saved.categoryId) return null
    const category = categories.byId(saved.categoryId)
    if (!category || category.kind !== 'expense') return null
    const rows = budgets.all.filter((b) => b.categoryId === category.id)
    if (!rows.length) return null

    const d = new Date(saved.date)
    const year = d.getFullYear()
    const month = d.getMonth()
    const period: BudgetDisplayPeriod = { granularity: 'month', year, start: startOfMonth(year, month), end: endOfMonth(year, month) }
    const currency = sharedBudgetCurrency(budgetRowsInPeriod(rows, period), amounts.code)
    const amount = categoryBudgetIn(rows, period, currency, amounts.convert)

    const ids = new Set([category.id, ...categories.childrenOf(category.id, true).map((c) => c.id)])
    const amountOf = (tx: Transaction) => amounts.amountIn(tx, currency)
    const prior = before.filter((tx) => tx.date >= period.start && tx.date <= period.end)
    const after = [...prior.filter((tx) => tx.id !== saved.id), saved]
    const over = budgetJustExceeded(categorySpent(prior, ids, amountOf), categorySpent(after, ids, amountOf), amount)
    return over == null ? null : { category, over, currency, year, month }
  }

  return { overrun }
}

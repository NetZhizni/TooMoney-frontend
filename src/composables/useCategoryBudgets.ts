import { useBudgetsStore } from '../stores/budgets'
import { useCategoriesStore } from '../stores/categories'
import { usePeriodStore } from '../stores/period'
import { useAmountInBase } from './useAmountInBase'
import { budgetRowsInPeriod, categoryBudgetIn, sharedBudgetCurrency } from '../utils/budget'
import type { Transaction } from '../types/models'

/** A category's budget against what it has spent (or received) over the period shown. */
export interface CategoryBudgetFigures {
  /** The currency the budget was set in (see utils/budget.ts's sharedBudgetCurrency); `amount` and `spent` are in it. */
  currency: string
  /** The budget, prorated to the period shown (see utils/budget.ts's proratedBudgetAmount). Always > 0. */
  amount: number
  spent: number
  /** `amount` in the shown ("Показувати суми в…") currency: what a page's totals add up. */
  amountShown: number
  /** `spent` in the shown currency: the caller's own figure, handed back. */
  spentShown: number
}

/**
 * A category's budget measured in the currency it was set in, not in the
 * shown one: "500 € budget, 380 € spent" is exact when the operations were
 * in euros, instead of two conversions at different days' rates that never
 * quite meet. What's spent is summed the way useAmountInBase sums for the
 * shown currency, just into the budget's (an operation's own figure in it
 * when it has one, its day's rate otherwise). Only the page's totals (a
 * kind's planned and spent) stay in the shown currency (`amountShown`).
 *
 * Takes the caller's useAmountInBase() so the page loads its rates once.
 */
export function useCategoryBudgets(amounts: ReturnType<typeof useAmountInBase> = useAmountInBase()) {
  const budgets = useBudgetsStore()
  const categories = useCategoriesStore()
  const period = usePeriodStore()

  /** What the category and its subcategories (archived ones too, like every rolled-up total) took over `txs`, in `currency`. */
  function spentIn(categoryId: string, currency: string, txs: Transaction[]): number {
    const ids = new Set([categoryId, ...categories.childrenOf(categoryId, true).map((c) => c.id)])
    let sum = 0
    for (const tx of txs) {
      const id = tx.subcategoryId ?? tx.categoryId
      if (id && ids.has(id)) sum += amounts.amountIn(tx, currency)
    }
    return sum
  }

  /**
   * The category's budget for the active period, or null when it has none
   * there. `periodTransactions` are the period's operations and `spentShown`
   * the category's rolled-up total of them in the shown currency, both the
   * caller's own, so a budget in the shown currency reads exactly what the
   * rest of the page does.
   */
  function figuresFor(categoryId: string, periodTransactions: Transaction[], spentShown: number): CategoryBudgetFigures | null {
    const rows = budgets.all.filter((b) => b.categoryId === categoryId)
    if (!rows.length) return null
    const shown = amounts.code
    const currency = sharedBudgetCurrency(budgetRowsInPeriod(rows, period), shown)
    const amountShown = categoryBudgetIn(rows, period, shown, amounts.convert)
    const amount = currency === shown ? amountShown : categoryBudgetIn(rows, period, currency, amounts.convert)
    if (amount <= 0) return null
    const spent = currency === shown ? spentShown : spentIn(categoryId, currency, periodTransactions)
    return { currency, amount, spent, amountShown, spentShown }
  }

  return { figuresFor, spentIn }
}

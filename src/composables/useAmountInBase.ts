import { computed, reactive } from 'vue'
import { useAllAccountsStore } from '../stores/allAccounts'
import { useCategoriesStore } from '../stores/categories'
import { useSettingsStore } from '../stores/settings'
import { useTransactionsStore } from '../stores/transactions'
import { useBaseCurrency } from './useBaseCurrency'
import { resolveCategoryCurrency } from '../utils/currencies'
import { otherCurrencyAmount, signedAmountInCurrency } from '../utils/transactionAmounts'
import type { Transaction } from '../types/models'

/**
 * A transaction's magnitude in the currency amounts are shown in ("Показувати
 * суми в…", i.e. the base currency) — exact when the transaction recorded a
 * figure in it (its own amount, or its second amount `toAmount` in the
 * currency recorded with it), converted at the rate of the transaction's own
 * day only when it recorded neither (see utils/transactionAmounts.ts's
 * signedAmountInCurrency). The one figure every page that totals operations
 * across currencies uses — the Categories ring and tiles, a category's own
 * details, the Budget page — so they all agree on a period's totals.
 *
 * Also hands out the underlying useBaseCurrency() instance's `code`/`convert`,
 * so a caller needing both doesn't load the same rate snapshots twice.
 */
export function useAmountInBase() {
  const categories = useCategoriesStore()
  const allAccounts = useAllAccountsStore()
  const settings = useSettingsStore()
  const transactions = useTransactionsStore()
  const baseCurrency = useBaseCurrency()

  function amountInBase(t: Transaction): number {
    const other = otherCurrencyAmount(
      t,
      (id) => allAccounts.byId(id)?.currency,
      (id) => resolveCategoryCurrency(categories.byId(id), settings.baseCurrency, transactions.all),
    )
    return Math.abs(signedAmountInCurrency(t.amount, t.currency, baseCurrency.code, other, baseCurrency.toBase, t.date))
  }

  return reactive({
    // A computed, not `baseCurrency.code` read here: that would freeze today's
    // value instead of following a switch in "Показувати суми в…".
    code: computed(() => baseCurrency.code),
    convert: baseCurrency.convert,
    amountInBase,
  })
}

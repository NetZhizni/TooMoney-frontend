<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AmountEntryModal from '../common/AmountEntryModal.vue'
import CurrencyPickerModal from '../layout/CurrencyPickerModal.vue'
import { useBudgetsStore } from '../../stores/budgets'
import { useSettingsStore } from '../../stores/settings'
import { useTransactionsStore } from '../../stores/transactions'
import { useFavoriteCurrenciesStore } from '../../stores/favoriteCurrencies'
import { useCategoryBudgets } from '../../composables/useCategoryBudgets'
import { parseMonthKey, roundToNiceAmount, shiftMonthKey } from '../../utils/budget'
import { currencyChoices, resolveCategoryCurrency } from '../../utils/currencies'
import { recentCategorySideCurrencies } from '../../utils/transactionAmounts'
import { formatMoney, startOfMonth, endOfMonth } from '../../utils/format'
import { t } from '../../i18n'
import type { Category } from '../../types/models'

// The keypad a category's budget for one month is set with, in the currency
// picked here (Budget.currency) — the category's own by default, whatever
// currency the pages show amounts in. Shared by BudgetDataView.vue and
// CategoryDetailModal.vue. Saves (and deletes, on 0) by itself.
const props = defineProps<{
  open: boolean
  category: Category | null
  // 'YYYY-MM', the month the budget is for (see utils/budget.ts's month keys).
  month: string | null
}>()
const emit = defineEmits<{ close: [] }>()

const budgets = useBudgetsStore()
const settings = useSettingsStore()
const transactions = useTransactionsStore()
const favoriteCurrencies = useFavoriteCurrenciesStore()
const { spentIn } = useCategoryBudgets()

const existing = computed(() => (props.category && props.month ? budgets.forCategory(props.category.id, props.month) : undefined))
const previous = computed(() =>
  props.category && props.month ? budgets.forCategory(props.category.id, shiftMonthKey(props.month, -1)) : undefined,
)
const categoryCurrency = computed(() => resolveCategoryCurrency(props.category, settings.baseCurrency, transactions.all))

// The currency the keypad is in. Switching it keeps the number typed so far
// (it re-labels it, never converts it): the amount is usually typed after
// the currency is picked, and a converted figure would rarely be a round one.
const currency = ref(settings.baseCurrency)
const initialAmount = ref<number | null>(null)
const showCurrencyPicker = ref(false)

/** What the category took in `month`'s calendar month, in `code`. */
function spentInMonth(month: string, code: string): number {
  if (!props.category) return 0
  const { year, month: m } = parseMonthKey(month)
  return spentIn(props.category.id, code, transactions.forPeriod(startOfMonth(year, m), endOfMonth(year, m)))
}

// A starting-point suggestion from the average of however many of the last
// few FULL calendar months actually had any spend in the category: a month
// with none is skipped rather than dragging the average toward zero for a
// category that simply didn't come up every month (e.g. "Подорожі").
const FORECAST_MONTHS = 3

function forecastIn(code: string): number {
  if (!props.month) return 0
  let sum = 0
  let count = 0
  for (let i = 1; i <= FORECAST_MONTHS; i++) {
    const spent = spentInMonth(shiftMonthKey(props.month, -i), code)
    if (spent > 0) {
      sum += spent
      count++
    }
  }
  return count > 0 ? roundToNiceAmount(sum / count) : 0
}

// Each opening starts from the budget as set, in its own currency. With
// nothing set yet: last month's (a deliberate past decision, in the currency
// it was set in), else the forecast in the category's currency, else blank.
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      showCurrencyPicker.value = false
      return
    }
    const set = existing.value ?? previous.value
    currency.value = set?.currency || categoryCurrency.value
    if (set) {
      initialAmount.value = set.amount
      return
    }
    const forecast = forecastIn(currency.value)
    initialAmount.value = forecast > 0 ? forecast : null
  },
)

// Same chips as TransactionFormModal.vue's category-side currency row: the
// category's own first, then last month's budget's and the ones its
// operations were recently recorded in, the shown currency, the favourites,
// and "Інша…" for anything else.
const currencyOptions = computed<string[]>(() => {
  if (!props.category) return []
  const recent = recentCategorySideCurrencies(transactions.all, props.category.id, () => categoryCurrency.value)
  return currencyChoices({
    main: categoryCurrency.value,
    recent: previous.value?.currency ? [previous.value.currency, ...recent] : recent,
    account: settings.baseCurrency,
    favorites: favoriteCurrencies.codes,
    active: currency.value,
  })
})

// The category's own "Формат валюти" override, only while the keypad is in its currency.
const currencyDisplay = computed(() => (currency.value === categoryCurrency.value ? props.category?.currencyDisplay : undefined))

interface QuickSuggestion {
  key: string
  label: string
  amount: number
  currency: string
}

/**
 * The keypad's quick-pick row (see AmountKeypad.vue's slot, forwarded
 * through AmountEntryModal.vue), each hidden when it has nothing meaningful
 * to offer: last month's budget as it was set, currency included; what the
 * month took so far; and the forecast above. The last two are in the
 * keypad's currency, and follow it when it's switched.
 */
const quickSuggestions = computed<QuickSuggestion[]>(() => {
  if (!props.category || !props.month) return []
  const list: QuickSuggestion[] = []
  const prev = previous.value
  if (prev) list.push({ key: 'previous', label: t('budget.quickPrevious'), amount: prev.amount, currency: prev.currency || currency.value })
  const current = Math.round(spentInMonth(props.month, currency.value) * 100) / 100
  if (current > 0) list.push({ key: 'current', label: t('budget.quickCurrent'), amount: current, currency: currency.value })
  const forecast = forecastIn(currency.value)
  // Don't repeat a figure already offered above under a different label.
  if (forecast > 0 && !list.some((s) => s.amount === forecast && s.currency === currency.value)) {
    list.push({ key: 'forecast', label: t('budget.quickForecast'), amount: forecast, currency: currency.value })
  }
  return list
})

async function save(amount: number, code: string) {
  const category = props.category
  const month = props.month
  if (!category || !month) return
  const current = existing.value
  if (amount <= 0) {
    if (current) await budgets.remove(current.id)
    return
  }
  if (current) await budgets.update(current.id, { amount, currency: code })
  else await budgets.add({ categoryId: category.id, amount, currency: code, period: 'monthly', month })
}

/** Applies a quick-pick suggestion straight away (no extra confirm tap) and closes the popup. */
async function quickApply(s: QuickSuggestion) {
  await save(s.amount, s.currency)
  emit('close')
}
</script>

<template>
  <AmountEntryModal
    :open="open"
    :title="category?.name ?? ''"
    :initial-value="initialAmount"
    :currency="currency"
    :currency-display="currencyDisplay"
    :label="t('categories.detail.monthlyBudget')"
    :accent-color="category?.color"
    @close="emit('close')"
    @confirm="(amount) => save(amount, currency)"
  >
    <div class="chip-scroller currency-row scrollbar-none" role="group" :aria-label="t('budget.currencyPickerTitle')">
      <button
        v-for="code in currencyOptions"
        :key="code"
        type="button"
        class="chip currency-chip"
        :class="{ selected: code === currency }"
        :aria-pressed="code === currency"
        @click="currency = code"
      >
        {{ code }}
      </button>
      <button type="button" class="chip currency-chip" @click="showCurrencyPicker = true">
        {{ t('transactions.form.otherCurrency') }}
      </button>
    </div>

    <div v-if="quickSuggestions.length" class="quick-row">
      <button v-for="s in quickSuggestions" :key="s.key" type="button" class="quick-btn" @click="quickApply(s)">
        <span class="quick-title">{{ s.label }}</span>
        <span class="quick-sub">{{ formatMoney(s.amount, s.currency) }}</span>
      </button>
    </div>
  </AmountEntryModal>

  <CurrencyPickerModal
    :open="showCurrencyPicker"
    :selected="currency"
    :title="t('budget.currencyPickerTitle')"
    top
    @close="showCurrencyPicker = false"
    @select="(code) => (currency = code)"
  />
</template>

<style lang="scss" scoped>
/* .chip, .chip-scroller and the quick-pick tiles (.quick-*) are global — see DESIGN.md. */
.currency-row {
  align-items: center;
  /* AmountKeypad's own column gap already spaces it from the quick row. */
  padding-bottom: 2px;
}

.currency-chip {
  font-weight: 600;
}

.currency-chip.selected {
  background: var(--accent);
}
</style>

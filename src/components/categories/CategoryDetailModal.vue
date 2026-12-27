<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import ReorderControls from '../common/ReorderControls.vue'
import CategoryBudgetIcon from './CategoryBudgetIcon.vue'
import BudgetEntryModal from './BudgetEntryModal.vue'
import { useCategoriesStore } from '../../stores/categories'
import { usePeriodStore } from '../../stores/period'
import { useSettingsStore } from '../../stores/settings'
import { useTransactionsStore } from '../../stores/transactions'
import { useAmountInBase } from '../../composables/useAmountInBase'
import { useCategoryBudgets } from '../../composables/useCategoryBudgets'
import { useCountUp } from '../../composables/useCountUp'
import { useReorder } from '../../composables/useReorder'
import { budgetProgress, monthKey, monthKeyFromTimestamp } from '../../utils/budget'
import { formatMoney } from '../../utils/format'
import { resolveCategoryCurrency } from '../../utils/currencies'
import { categorySideAmount } from '../../utils/transactionAmounts'
import { t, type MessageKey } from '../../i18n'
import type { Category } from '../../types/models'

// `category` is nullable because this component stays permanently mounted
// (see the `open` prop / popups pattern) — it's only ever null before the
// first open, since Modal's own `v-if="open"` never renders the slot content
// (and so never reads `category`) until a caller has set it.
const props = defineProps<{
  open: boolean
  category: Category | null
  totals: Record<string, number> // categoryId -> amount for the active period, in `currency`
  // The shown ("Показувати суми в…") currency — every amount here is in it,
  // same as on CategoriesDataView.vue, whatever currency the category itself
  // or its operations are in. All but the budget's, which is in the currency
  // it was set in (see useCategoryBudgets).
  currency: string
  readonly?: boolean
}>()

const emit = defineEmits<{
  close: []
  edit: [Category]
  addSubcategory: [Category]
  editSubcategory: [Category]
  viewOperations: [Category]
  addOperation: [Category]
}>()

const categories = useCategoriesStore()
const period = usePeriodStore()
const settings = useSettingsStore()
const transactions = useTransactionsStore()
const baseCurrency = useAmountInBase()
const categoryBudgets = useCategoryBudgets(baseCurrency)

const children = computed(() => (props.category ? categories.childrenOf(props.category.id, true) : []))
// Archived ones keep their place among the others, so they move like the rest.
const reorder = useReorder<Category>({
  items: () => children.value,
  nameOf: (c) => c.name,
  enabled: () => props.open && !props.readonly,
  save: categories.reorder,
})
const total = computed(() => (props.category ? props.totals[props.category.id] ?? 0 : 0))
// Counts to the period's new total (swiping the period, an operation added
// from here); another category's opens on its own figure.
const animatedTotal = useCountUp(total, { subject: () => props.category?.id })

/** This category and every subcategory under it — what its rolled-up totals count. */
const ownIds = computed(() => new Set(props.category ? [props.category.id, ...children.value.map((c) => c.id)] : []))

const periodTransactions = computed(() => transactions.forPeriod(period.start, period.end))

/**
 * The active period's operations summed per currency they were recorded in
 * on the category's side (see utils/transactionAmounts.ts's
 * categorySideAmount) — "32,76 lei + 300 ₴": exact figures, no rates,
 * next to `total`, which converts whatever isn't in the shown currency.
 * Largest first. Only shown when it says something `total` doesn't — some
 * operation recorded in another currency than the shown one.
 */
const currencyBreakdown = computed(() => {
  const category = props.category
  if (!category) return []
  const categoryCurrency = () => resolveCategoryCurrency(category, settings.baseCurrency, transactions.all)
  const sums = new Map<string, number>()
  for (const tx of periodTransactions.value) {
    const id = tx.subcategoryId ?? tx.categoryId
    if (tx.type === 'transfer' || !id || !ownIds.value.has(id)) continue
    const { amount, currency } = categorySideAmount(tx, categoryCurrency)
    sums.set(currency, (sums.get(currency) ?? 0) + amount)
  }
  const inShown = (amount: number, currency: string) => baseCurrency.convert(amount, currency, props.currency)
  return [...sums]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => inShown(b.amount, b.currency) - inShown(a.amount, a.currency))
})
const currencyBreakdownLabel = computed(() =>
  currencyBreakdown.value.some((part) => part.currency !== props.currency)
    ? t('categories.detail.byCurrency', {
        amounts: currencyBreakdown.value.map((part) => formatMoney(part.amount, part.currency)).join(' + '),
      })
    : '',
)

// A budget setting only ever applies to one specific calendar month (see
// types/models.ts's Budget.month) — editing always targets exactly ONE such
// month: the active month in 'month' view, or the month containing the
// specific day/week being viewed. 'year'/'all' don't resolve to a single
// month, so editing is disabled then (the amount shown is still whatever
// budgetFigures below recalculates it to, just read-only) — same pattern as
// BudgetDataView.vue's own editMonthKey.
const editMonthKey = computed<string | null>(() => {
  switch (period.granularity) {
    case 'month':
      return monthKey(period.year, period.month)
    case 'day':
    case 'week':
      return monthKeyFromTimestamp(period.anchor)
    default:
      return null
  }
})

const showBudgetEntry = ref(false)
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) showBudgetEntry.value = false
  },
)

/**
 * The category's budget for the active period (the whole family's in "Всі"),
 * recalculated for whatever granularity is on screen, and what it took
 * against it, both in the currency the budget was set in — see
 * useCategoryBudgets. Shared with BudgetDataView.vue/CategoriesDataView.vue.
 */
const budgetFigures = computed(() =>
  props.category ? categoryBudgets.figuresFor(props.category.id, periodTransactions.value, total.value) : null,
)

/** A short note on HOW budgetFigures above was calculated — omitted for 'month' itself, where it's simply the amount as set, nothing to explain. */
const budgetCalcNoteKey = computed<MessageKey | null>(() => {
  switch (period.granularity) {
    case 'day':
      return 'categories.detail.budgetDayNote'
    case 'week':
      return 'categories.detail.budgetWeekNote'
    case 'year':
      return 'categories.detail.budgetYearNote'
    case 'all':
      return 'categories.detail.budgetAllNote'
    default:
      return null
  }
})

/** Shows the section whenever there's a prorated amount to display, or (failing that) editing is still possible so it's worth offering the "set a budget" placeholder. Hidden only for 'year'/'all' with nothing ever set — nothing to show, nothing to tap. */
const showBudgetSection = computed(() => !!budgetFigures.value || (!props.readonly && !!editMonthKey.value))

const progress = computed(() => (budgetFigures.value ? budgetProgress(budgetFigures.value.spent, budgetFigures.value.amount) : null))

// Exceeding an EXPENSE budget is bad (overspent) but exceeding an INCOME one
// is good (earned more than planned) — the text must never flag the latter
// as a red "over" state the way it does the former. The icon itself always
// stays the category's own color regardless — see CategoryBudgetIcon.vue,
// which never turns its fill red the way BudgetFillIcon's own `over` prop can.
const isIncome = computed(() => props.category?.kind === 'income')
const badOver = computed(() => !!progress.value?.over && !isIncome.value)
const goodOver = computed(() => !!progress.value?.over && isIncome.value)

const remainingLabel = computed(() => {
  const p = progress.value
  const f = budgetFigures.value
  if (!p || !f) return ''
  const remaining = p.amount - p.spent
  const amount = formatMoney(Math.abs(remaining), f.currency)
  return p.over ? t('categories.budgetOver', { amount }) : t('categories.budgetRemaining', { amount })
})
</script>

<template>
  <Modal :open="open" :title="t('categories.detail.title')" @close="emit('close')">
    <template v-if="category">
      <div class="detail-top">
        <div class="detail-head">
          <IconCircle :icon="category.icon" :color="category.color" :size="64" />
          <div class="detail-head-text">
            <span class="detail-name">{{ category.name }}</span>
            <span class="detail-amount" :style="{ color: category.color }">{{ formatMoney(animatedTotal, currency) }}</span>
            <span v-if="currencyBreakdownLabel" class="detail-meta">{{ currencyBreakdownLabel }}</span>
          </div>
        </div>

        <div class="btn-stack">
          <div class="btn-row detail-actions">
            <button v-if="!readonly" class="btn btn-primary" @click="emit('addOperation', category)">{{ t('categories.detail.addOperation') }}</button>
            <button class="btn btn-secondary" @click="emit('viewOperations', category)">{{ t('categories.detail.operationsForPeriod') }}</button>
          </div>
          <button v-if="!readonly" class="btn btn-secondary btn-block" @click="emit('edit', category)">{{ t('categories.detail.editCategory') }}</button>
        </div>
      </div>

      <div v-if="showBudgetSection" class="sheet-section">
        <div class="sub-header">
          <span>{{ t('categories.detail.monthlyBudget') }}</span>
        </div>
        <div
          class="budget-view"
          :class="{ 'budget-view--static': readonly || !editMonthKey }"
          @click="!readonly && editMonthKey && (showBudgetEntry = true)"
        >
          <CategoryBudgetIcon :icon="category.icon" :color="category.color" :pct="progress?.pct" :size="44" />
          <div class="budget-info">
            <span v-if="budgetFigures" :class="{ bad: badOver, good: goodOver }">
              {{ t('categories.detail.spentOf', { spent: formatMoney(budgetFigures.spent, budgetFigures.currency), budget: formatMoney(budgetFigures.amount, budgetFigures.currency) }) }}
            </span>
            <span v-else class="budget-placeholder">{{ t('budget.setAmount') }}</span>
            <span v-if="budgetFigures" class="budget-remaining" :class="{ bad: badOver, good: goodOver }">{{ remainingLabel }}</span>
            <span v-if="budgetCalcNoteKey" class="budget-note">{{ t(budgetCalcNoteKey) }}</span>
          </div>
        </div>
      </div>

      <div class="sheet-section">
        <div class="sub-header">
          <span>{{ t('categories.detail.subcategories') }}</span>
          <button v-if="reorder.active" class="link" @click="reorder.exit()">{{ t('common.done') }}</button>
          <button v-else-if="!readonly" class="link" @click="emit('addSubcategory', category)">{{ t('categories.detail.addSubcategory') }}</button>
        </div>
        <p v-if="!children.length" class="empty">{{ t('categories.detail.noSubcategories') }}</p>
        <TransitionGroup v-else tag="ul" name="sub-item" :css="false" class="sub-list" v-bind="reorder.listProps">
          <li
            v-for="child in reorder.list"
            :key="child.id"
            :data-reorder-id="child.id"
            class="sub-item"
            :class="{ 'sub-item--static': readonly }"
            @click="!readonly && emit('editSubcategory', child)"
          >
            <IconCircle :icon="child.icon" :color="child.color" :size="36" />
            <span class="sub-name" :class="{ archived: child.archived }">{{ child.name }}</span>
            <span class="sub-amount" :style="{ color: child.color }">
              {{ formatMoney(totals[child.id] ?? 0, currency) }}
            </span>
            <button v-if="reorder.active" class="reorder-handle" data-reorder-handle :aria-label="t('reorder.menuTitle', { name: child.name })">
              <MdiIcon name="mdiDragHorizontalVariant" :size="24" />
            </button>
          </li>
        </TransitionGroup>
        <ReorderControls :reorder="reorder" in-popup />
      </div>
    </template>
  </Modal>

  <BudgetEntryModal
    :open="showBudgetEntry"
    :category="category"
    :month="editMonthKey"
    @close="showBudgetEntry = false"
  />
</template>

<style lang="scss" scoped>
/* A section's header line, then its content. */
.sheet-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sub-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: var(--fs-footnote);
  color: var(--text-secondary);
  font-weight: 600;
}
.link {
  border: none;
  background: none;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  font-size: var(--fs-footnote);
}
.sub-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sub-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 4px;
  cursor: pointer;
  border-radius: var(--radius-sm);

  @include hover() {
    background: var(--surface-2);
  }
}

.sub-item-move {
  @include transition(transform, var(--dur-base));
}

/* As tall as the row, and it brings its own space at the sides. */
.sub-item .reorder-handle {
  margin-block: -8px;
  margin-inline: -12px -4px;
}

.sub-item--static {
  cursor: default;

  @include hover() {
    background: none;
  }
}
.sub-name {
  flex: 1;
  font-size: var(--fs-body);
}
.sub-name.archived {
  color: var(--text-muted);
  font-style: italic;
}
.sub-amount {
  font-size: var(--fs-footnote);
  font-weight: 600;
}


.budget-view {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  border: none;
  background: none;
  padding: 4px;
  margin: -4px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  text-align: left;
  @include transition(background-color);

  @include hover() {
    background: var(--surface-2);
  }
}

.budget-view--static {
  cursor: default;

  @include hover() {
    background: none;
  }
}

.budget-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-footnote);
  color: var(--text-secondary);
}

.budget-info .bad {
  color: var(--expense);
  font-weight: 600;
}

.budget-info .good {
  color: var(--income);
  font-weight: 600;
}

.budget-placeholder {
  color: var(--text-muted);
}

.budget-remaining {
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.budget-remaining.bad {
  color: var(--expense);
}

.budget-remaining.good {
  color: var(--income);
}

.budget-note {
  font-size: var(--fs-caption-sm);
  color: var(--text-muted);
}
</style>

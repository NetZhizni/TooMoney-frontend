<script setup lang="ts">
import { computed, ref } from 'vue'
import { useCategoriesStore } from '../stores/categories'
import { useTransactionsStore } from '../stores/transactions'
import { useBudgetsStore } from '../stores/budgets'
import { usePeriodStore } from '../stores/period'
import { useSettingsStore } from '../stores/settings'
import { useViewAsStore } from '../stores/viewAs'
import { useProfilesStore } from '../stores/profiles'
import { useAuthStore } from '../stores/auth'
import { useAmountInBase } from '../composables/useAmountInBase'
import { useCategoryBudgets, type CategoryBudgetFigures } from '../composables/useCategoryBudgets'
import { useCountUp } from '../composables/useCountUp'
import { useReorder } from '../composables/useReorder'
import Segmented from '../components/common/Segmented.vue'
import CategoryBudgetIcon from '../components/categories/CategoryBudgetIcon.vue'
import BudgetEntryModal from '../components/categories/BudgetEntryModal.vue'
import MdiIcon from '../components/common/MdiIcon.vue'
import PageFab from '../components/common/PageFab.vue'
import ReorderControls from '../components/common/ReorderControls.vue'
import { budgetAmountIn, monthKey, monthKeyFromTimestamp, parseMonthKey, shiftMonthKey } from '../utils/budget'
import { endOfDay, formatMoney, MONTHS_GENITIVE } from '../utils/format'
import { elapsedShare, pace } from '../utils/budgetPace'
import { t } from '../i18n'
import type { Budget, Category, CategoryKind } from '../types/models'

const categories = useCategoriesStore()
const transactions = useTransactionsStore()
const budgets = useBudgetsStore()
const period = usePeriodStore()
const settings = useSettingsStore()
const viewAs = useViewAsStore()
const profiles = useProfilesStore()
const authStore = useAuthStore()
// The page's totals (planned and spent per kind, the plan's balance) are in
// the currency chosen in "Показувати суми в…" (the base currency), same as
// CategoriesDataView.vue: one currency for every category, so they add up.
// A category's own row is in the currency its budget was set in
// (Budget.currency, picked in BudgetEntryModal.vue), so "500 € budget, 380 €
// spent" stays exact — see useCategoryBudgets.
const baseCurrency = useAmountInBase()
const categoryBudgets = useCategoryBudgets(baseCurrency)

const readOnly = computed(() => viewAs.isReadOnly)
const isAll = computed(() => viewAs.mode === 'all')

const kind = ref<CategoryKind>('expense')
const kindOptions = computed(() => [
  { value: 'expense', label: t('categories.expense') },
  { value: 'income', label: t('categories.income') },
])

const expenseCategories = computed(() => categories.topLevel('expense'))
const incomeCategories = computed(() => categories.topLevel('income'))
// Budget figures (below) are built once for BOTH kinds — the plan summary
// above the toggle needs both anyway.
const allVisibleCategories = computed(() => [...expenseCategories.value, ...incomeCategories.value])

// --- spent this period, per top-level category (rolled up with its
// subcategories), in the shown currency — same as CategoriesDataView.vue's own.
const periodTransactions = computed(() => transactions.forPeriod(period.start, period.end))

const directTotals = computed(() => {
  const map: Record<string, number> = {}
  for (const tx of periodTransactions.value) {
    const id = tx.subcategoryId ?? tx.categoryId
    if (!id) continue
    map[id] = (map[id] ?? 0) + baseCurrency.amountInBase(tx)
  }
  return map
})

const rolledTotals = computed(() => {
  const map: Record<string, number> = { ...directTotals.value }
  for (const top of categories.all.filter((c) => c.parentId === null)) {
    const kids = categories.childrenOf(top.id, true)
    const kidsSum = kids.reduce((s, k) => s + (directTotals.value[k.id] ?? 0), 0)
    map[top.id] = (map[top.id] ?? 0) + kidsSum
  }
  return map
})

// --- budgets: settings always stay per-calendar-month (see types/models.ts's
// Budget.month) — but the page is shown at whatever period granularity the
// user has picked (day/week/month/year/all, via PeriodSwitcher). `editMonthKey`
// is the ONE month editing ever targets: the active month in 'month' view,
// or the month containing the specific day/week being viewed. 'year'/'all'
// don't resolve to a single month, so editing is disabled there (rows go
// read-only) — see openEntry/budget-row--static below.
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
const previousMonth = computed(() => (editMonthKey.value ? shiftMonthKey(editMonthKey.value, -1) : null))
const previousMonthLabel = computed(() => {
  if (!previousMonth.value) return ''
  const { year, month } = parseMonthKey(previousMonth.value)
  return `${MONTHS_GENITIVE[month]} ${year}`
})

/**
 * Each category's budget for the active period against what it took, in
 * the budget's own currency — null for one with none set. See
 * useCategoryBudgets for the day/week/year/all prorating, and the whole
 * family's rows summed in "Всі".
 */
const figuresByCategory = computed<Record<string, CategoryBudgetFigures | null>>(() => {
  const map: Record<string, CategoryBudgetFigures | null> = {}
  for (const c of allVisibleCategories.value) {
    map[c.id] = categoryBudgets.figuresFor(c.id, periodTransactions.value, rolledTotals.value[c.id] ?? 0)
  }
  return map
})

/** A category's budget for the period in the shown currency, 0 for none — what the totals add up. */
function plannedShown(categoryId: string): number {
  return figuresByCategory.value[categoryId]?.amountShown ?? 0
}

// In "Всі" mode `budgets.all` already holds every family member's rows (see
// stores/budgets.ts's collection query) — self/other-member modes only ever
// have one row per category, so grouping by categoryId is a no-op there.
// Only meaningful for the editable month (empty in 'year'/'all' view).
function budgetsForCategory(categoryId: string): Budget[] {
  if (!editMonthKey.value) return []
  return budgets.forMonth(editMonthKey.value).filter((b) => b.categoryId === categoryId)
}

interface MemberAmount {
  name: string
  amount: number
  currency: string
  isSelf: boolean
}

/** Per-member breakdown for "Всі" mode's category rows, in the row's currency — empty everywhere else. */
function membersFor(categoryId: string, currency: string): MemberAmount[] {
  if (!isAll.value) return []
  return budgetsForCategory(categoryId)
    .map((b) => ({
      name: b.ownerId === authStore.uid ? t('layout.userSwitcher.you') : (profiles.byId(b.ownerId)?.displayName ?? '—'),
      amount: budgetAmountIn(b, currency, baseCurrency.convert),
      currency,
      isSelf: b.ownerId === authStore.uid,
    }))
    .sort((a, b) => Number(b.isSelf) - Number(a.isSelf))
}

interface BudgetRow {
  category: Category
  figures: CategoryBudgetFigures | null
  /** Spend-vs-budget %, capped at 100, or null with no budget (CategoryBudgetIcon.vue then renders a plain icon instead of a fill). */
  pct: number | null
  /** Red only in the remaining-figure TEXT for an overspent EXPENSE — exceeding an income goal is good news, never flagged this way. The icon itself never turns red either way — see CategoryBudgetIcon.vue. */
  bad: boolean
  /** What it took this period: in the budget's currency, then "≈" the shown one when they differ — the latter is what the kind's total counts. */
  spentLabel: string
  members: MemberAmount[]
  /** An expense spending ahead of the days gone by, still within its budget (see paceShare). */
  aheadOfPace: boolean
}

// How much of the period shown has gone by, to the end of today (so on the
// morning of the 1st, a day's worth of the budget is already expected), or
// null for a past or future period, or "all time": no "today" to measure.
// Marked on each budgeted icon, see BudgetFillIcon.vue.
const paceShare = computed(() => (period.granularity === 'all' ? null : elapsedShare(period.start, period.end, endOfDay(Date.now()))))

function rowFor(c: Category): BudgetRow {
  const figures = figuresByCategory.value[c.id] ?? null
  const shown = formatMoney(rolledTotals.value[c.id] ?? 0, baseCurrency.code)
  const pct = figures ? Math.min(100, Math.round((figures.spent / figures.amount) * 100)) : null
  const bad = c.kind === 'expense' && !!figures && figures.spent > figures.amount
  return {
    category: c,
    figures,
    pct,
    bad,
    aheadOfPace: c.kind === 'expense' && !bad && pct != null && paceShare.value != null && pace(pct, paceShare.value) === 'over',
    spentLabel: figures && figures.currency !== baseCurrency.code ? `${formatMoney(figures.spent, figures.currency)} ≈ ${shown}` : shown,
    members: membersFor(c.id, figures?.currency ?? baseCurrency.code),
  }
}

interface KindSection {
  kind: CategoryKind
  plannedTotal: number
  actualTotal: number
  remaining: number
  remainingBad: boolean
}

// Totals are in the shown currency (amountShown, rolledTotals), so they're
// plain sums whatever currency each row's budget is in.
function buildSection(kind: CategoryKind, list: Category[]): KindSection {
  const plannedTotal = list.reduce((s, c) => s + plannedShown(c.id), 0)
  const actualTotal = list.reduce((s, c) => s + (rolledTotals.value[c.id] ?? 0), 0)
  const remaining = plannedTotal - actualTotal
  return {
    kind,
    plannedTotal,
    actualTotal,
    remaining,
    remainingBad: kind === 'expense' && remaining < 0,
  }
}

const activeCategories = computed(() => (kind.value === 'expense' ? expenseCategories.value : incomeCategories.value))
const activeSection = computed<KindSection>(() => buildSection(kind.value, activeCategories.value))

// The rows are in the categories' own order, the family's one: putting them
// in order here is putting the Categories page in order.
const reorder = useReorder<Category>({
  items: () => activeCategories.value,
  nameOf: (c) => c.name,
  enabled: () => !readOnly.value,
  save: categories.reorder,
})
// Every category of the kind gets a row — no more a separate compact grid for
// ones with nothing tracked yet (see CategoryTile.vue for that pattern
// instead, used on the Categories page).
const rows = computed(() => reorder.list.map(rowFor))

// A page-wide "planned income vs. planned expenses" summary, shown above the
// Витрати/Доходи toggle (not inside it) so it stays visible whichever side
// is currently open — the whole point is comparing both at once instead of
// having to flip back and forth. Budgeted amounts only (not actual spend),
// same as everything else buildSection's plannedTotal already covers.
const expensePlannedTotal = computed(() => expenseCategories.value.reduce((s, c) => s + plannedShown(c.id), 0))
const incomePlannedTotal = computed(() => incomeCategories.value.reduce((s, c) => s + plannedShown(c.id), 0))
const projectedBalance = computed(() => incomePlannedTotal.value - expensePlannedTotal.value)

// The figures count to each new value instead of jumping (see useCountUp).
const animatedIncomePlanned = useCountUp(incomePlannedTotal)
const animatedExpensePlanned = useCountUp(expensePlannedTotal)
const animatedProjectedBalance = useCountUp(projectedBalance)
const animatedRemaining = useCountUp(computed(() => activeSection.value.remaining))

// --- copy from previous month ---
const copying = ref(false)
const copyResult = ref<{ month: string; count: number } | null>(null)

const canCopyFromPrevious = computed(() => {
  if (readOnly.value || !editMonthKey.value || !previousMonth.value) return false
  const already = new Set(budgets.forMonth(editMonthKey.value).map((b) => b.categoryId))
  return budgets.forMonth(previousMonth.value).some((b) => !already.has(b.categoryId))
})

async function copyFromPrevious() {
  if (!editMonthKey.value) return
  copying.value = true
  try {
    const count = await budgets.copyFromPreviousMonth(editMonthKey.value)
    copyResult.value = { month: previousMonthLabel.value, count }
  } finally {
    copying.value = false
  }
}

// --- editing (own budget only — "Всі"/other-member views stay read-only, same
// as everywhere else). BudgetEntryModal.vue does the rest: the currency, the
// suggestions, saving.
const activeCategory = ref<Category | null>(null)
const showEntry = ref(false)

function openEntry(c: Category) {
  if (readOnly.value || !editMonthKey.value) return
  activeCategory.value = c
  showEntry.value = true
}
</script>

<template>
  <div class="metric-row">
    <div class="metric">
      <span class="metric-label">{{ t('categories.income') }}</span>
      <span class="metric-value good">{{ formatMoney(animatedIncomePlanned, settings.baseCurrency) }}</span>
    </div>
    <div class="metric">
      <span class="metric-label">{{ t('categories.expense') }}</span>
      <span class="metric-value bad">{{ formatMoney(animatedExpensePlanned, settings.baseCurrency) }}</span>
    </div>
    <div class="metric">
      <span class="metric-label">{{ t('budget.planBalance') }}</span>
      <span class="metric-value" :class="projectedBalance < 0 ? 'bad' : 'good'">{{ formatMoney(animatedProjectedBalance, settings.baseCurrency) }}</span>
    </div>
  </div>

  <Segmented
    class="kind-toggle"
    :model-value="kind"
    :options="kindOptions"
    @update:model-value="(v) => (kind = v as CategoryKind)"
  >
    <div class="budget-panel">
      <button v-if="!readOnly && canCopyFromPrevious" class="copy-banner" :disabled="copying" @click="copyFromPrevious">
        <MdiIcon name="mdiContentCopy" :size="16" />
        {{ copying ? t('budget.copying') : t('budget.copyFromPrevious', { month: previousMonthLabel }) }}
      </button>
      <p v-else-if="copyResult" class="copy-result">{{ t('budget.copied', { count: copyResult.count, month: copyResult.month }) }}</p>

      <div class="section-header" :class="activeSection.kind">
        <div class="section-header-main">
          <span class="section-header-title">{{ t(activeSection.kind === 'expense' ? 'categories.expense' : 'categories.income') }}</span>
          <span class="section-subtitle">
            {{ t(activeSection.kind === 'expense' ? 'budget.spentLine' : 'budget.receivedLine', { amount: formatMoney(activeSection.actualTotal, settings.baseCurrency) }) }}
          </span>
        </div>
        <div class="section-header-aside">
          <span class="section-remaining" :class="{ bad: activeSection.remainingBad }">{{ formatMoney(animatedRemaining, settings.baseCurrency) }}</span>
          <span class="section-caption">{{ t('budget.ofTotal', { amount: formatMoney(activeSection.plannedTotal, settings.baseCurrency) }) }}</span>
        </div>
      </div>

      <p v-if="!rows.length" class="empty">{{ t('transactions.picker.noCategories') }}</p>

      <!-- Only a move is animated (:css="false" leaves the rest at once): a kind's rows come and go with the whole panel. -->
      <TransitionGroup v-else tag="ul" name="budget-row" :css="false" class="budget-rows" v-bind="reorder.listProps">
        <li
          v-for="row in rows"
          :key="row.category.id"
          :data-reorder-id="row.category.id"
          class="budget-row"
          :class="{ 'budget-row--static': readOnly || !editMonthKey }"
          @click="!readOnly && editMonthKey && openEntry(row.category)"
        >
          <CategoryBudgetIcon :icon="row.category.icon" :color="row.category.color" :pct="row.pct" :pace="row.figures ? paceShare : null" :size="44" />
          <div class="row-text">
            <span class="row-title">{{ row.category.name }}</span>
            <span class="row-sub">{{ row.spentLabel }}</span>
            <span v-if="row.aheadOfPace" class="row-sub bad">{{ t('budget.aheadOfPace') }}</span>
            <span v-if="row.members.length" class="row-sub">
              {{ row.members.map((m) => `${m.name}: ${formatMoney(m.amount, m.currency)}`).join(' · ') }}
            </span>
          </div>
          <div class="row-amount-col">
            <template v-if="row.figures">
              <span class="row-amount" :class="row.bad ? 'bad' : 'good'">
                {{ formatMoney(row.figures.amount - row.figures.spent, row.figures.currency) }}
              </span>
              <span class="row-caption">{{ t('budget.ofTotal', { amount: formatMoney(row.figures.amount, row.figures.currency) }) }}</span>
            </template>
            <template v-else>
              <span class="row-amount muted">—</span>
              <span class="row-caption">{{ !readOnly && editMonthKey ? t('budget.setAmount') : '—' }}</span>
            </template>
          </div>
          <button v-if="reorder.active" class="reorder-handle" data-reorder-handle :aria-label="t('reorder.menuTitle', { name: row.category.name })">
            <MdiIcon name="mdiDragHorizontalVariant" :size="24" />
          </button>
        </li>
      </TransitionGroup>
      <ReorderControls :reorder="reorder" />
    </div>
  </Segmented>

  <PageFab v-if="!readOnly" :actions="[]" :reorder="reorder" :reorder-note="t('reorder.shared')" :preset-type="kind" />

  <BudgetEntryModal :open="showEntry" :category="activeCategory" :month="editMonthKey" @close="showEntry = false" />
</template>

<style lang="scss" scoped>
/* .metric*, .row-text / .row-title / .row-sub / .row-amount* and .empty are
   global — see DESIGN.md. */
.good {
  color: var(--income);
}

.bad {
  color: var(--expense);
}

/* The kind panel's blocks, as far apart as the page's own (DESIGN.md: 10). */
.budget-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.copy-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  border: none;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--fs-footnote);
  font-weight: 600;
  border-radius: var(--radius-md);
  padding: 10px 14px;
  cursor: pointer;
  @include transition((transform, opacity));
}

.copy-banner:disabled {
  opacity: 0.6;
  cursor: default;
}

.copy-result {
  text-align: center;
  font-size: var(--fs-caption);
  color: var(--text-muted);
  margin: 0;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-radius: var(--radius-md);
  padding: 14px 16px;
}

.section-header.expense {
  background: color-mix(in srgb, var(--expense) 14%, transparent);
}

.section-header.income {
  background: color-mix(in srgb, var(--income) 14%, transparent);
}

.section-header-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.section-header-title {
  font-size: var(--fs-headline);
  font-weight: 700;
}

.section-subtitle {
  font-size: var(--fs-caption);
  color: var(--text-secondary);
}

.section-header-aside {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.section-remaining {
  font-size: var(--fs-title);
  font-weight: 700;
  color: var(--income);
}

.section-remaining.bad {
  color: var(--expense);
}

.section-caption {
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.budget-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Same card row as the operations/accounts lists. */
.budget-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: var(--surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  @include transition(transform);
}

.budget-row:active {
  transform: scale(var(--press-scale));
}

.budget-row-move {
  @include transition(transform, var(--dur-base));
}

/* As tall as the card, and it brings its own space at the sides. */
.budget-row .reorder-handle {
  margin: -10px -12px;
}

.budget-row--static {
  cursor: default;
}

.budget-row--static:active {
  transform: none;
}

.row-caption {
  font-size: var(--fs-caption);
  color: var(--text-muted);
}
</style>


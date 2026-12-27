<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useTransactionsStore } from '../stores/transactions'
import { useCategoriesStore } from '../stores/categories'
import { useTagsStore } from '../stores/tags'
import { useAllAccountsStore } from '../stores/allAccounts'
import { useSettingsStore } from '../stores/settings'
import { usePeriodStore, PERIOD_TOTAL_LABEL_KEY } from '../stores/period'
import { useViewAsStore } from '../stores/viewAs'
import { usePopupsStore } from '../stores/popups'
import { useBaseCurrency } from '../composables/useBaseCurrency'
import { useCountUp } from '../composables/useCountUp'
import ExpenseIncomeChart, { type PeriodBar } from '../components/overview/ExpenseIncomeChart.vue'
import CategoryDonutChart from '../components/overview/CategoryDonutChart.vue'
import CategoryRankList, { type RankRow } from '../components/overview/CategoryRankList.vue'
import CategoryStatsModal, { type CategoryStatsDetail } from '../components/overview/CategoryStatsModal.vue'
import MdiIcon from '../components/common/MdiIcon.vue'
import PageFab from '../components/common/PageFab.vue'
import Segmented from '../components/common/Segmented.vue'
import { formatMoney, formatMoneyApprox, startOfMonth, endOfMonth, MONTHS_SHORT } from '../utils/format'
import { resolveCategoryCurrency } from '../utils/currencies'
import { otherCurrencyAmount as resolveOtherCurrencyAmount, signedAmountInCurrency } from '../utils/transactionAmounts'
import { isCrossProfileTransfer, transferCategoryLabel, TRANSFER_CATEGORY_ICON, TRANSFER_CATEGORY_COLOR } from '../utils/transferAnalytics'
import { changePct, periodStats } from '../utils/periodStats'
import { t } from '../i18n'
import type { CategoryKind, Transaction } from '../types/models'

const transactions = useTransactionsStore()
const categories = useCategoriesStore()
const tags = useTagsStore()
const allAccounts = useAllAccountsStore()
const settings = useSettingsStore()
const period = usePeriodStore()
const viewAs = useViewAsStore()
const popups = usePopupsStore()
const displayCurrency = useBaseCurrency() // name kept: this view fully normalizes to the base currency, same role the old override-aware composable played
const router = useRouter()

// The Витрати/Доходи switch atop the page — narrows every KPI, chart and
// ranking below to just the selected type. Named/typed the same way
// CategoriesDataView.vue's and BudgetDataView.vue's own toggle are.
const kind = ref<CategoryKind>('expense')
const kindOptions = computed(() => [
  { value: 'expense', label: t('overview.expenses') },
  { value: 'income', label: t('overview.income') },
])

/** See utils/transactionAmounts.ts's otherCurrencyAmount — resolvers are this view's own account/category lookups. */
function otherCurrencyAmount(t: Transaction): { amount: number; currency: string } | null {
  return resolveOtherCurrencyAmount(
    t,
    (id) => allAccounts.byId(id)?.currency,
    (id) => resolveCategoryCurrency(categories.byId(id), settings.baseCurrency, transactions.all),
  )
}

/**
 * A transaction's magnitude in the currently shown currency ("Показувати
 * суми в…") — exact when it matches the transaction's own currency or (via
 * `toAmount`) its category's/destination's, converted at the rate of the
 * transaction's own day only when it matches neither (see
 * signedAmountInCurrency). `t.amount` is always non-negative, so feeding it
 * in directly as "the signed amount" is safe — there's no sign to preserve
 * here, only the exact-vs-converted choice.
 */
function amountInBase(t: Transaction): number {
  return Math.abs(
    signedAmountInCurrency(t.amount, t.currency, displayCurrency.code, otherCurrencyAmount(t), displayCurrency.toBase, t.date),
  )
}

// The uid a cross-profile transfer is judged "sent" vs "received" from — the
// profile currently being browsed (self by default). In "Всі" mode there's
// no single perspective left, so cross-profile transfers are excluded
// entirely (money moving within the family isn't a real household expense/income).
const perspectiveUid = computed(() => (viewAs.mode === 'all' ? null : viewAs.effectiveUid))

// Id of the "Перекази" ranking row — a pseudo-category for cross-profile
// transfers, which have no category of their own.
const TRANSFERS_ID = '__transfers__'

function openCategoryOperations(categoryId: string) {
  // Transfers have no real categoryId to filter by — just go to the
  // unfiltered operations list.
  if (categoryId === TRANSFERS_ID) {
    router.push('/operations')
    return
  }
  router.push({ path: '/operations', query: { category: categoryId } })
}

const periodTransactions = computed(() => transactions.forPeriod(period.start, period.end))

// Cross-profile transfers count as an expense for whoever sent them / income
// for whoever received them (same-profile transfers stay excluded — see
// utils/transferAnalytics.ts for why).
const crossProfileTransferExpense = computed(() => {
  if (!perspectiveUid.value) return 0
  return periodTransactions.value
    .filter((t) => isCrossProfileTransfer(t) && t.ownerId === perspectiveUid.value)
    .reduce((s, t) => s + amountInBase(t), 0)
})
const crossProfileTransferIncome = computed(() => {
  if (!perspectiveUid.value) return 0
  return periodTransactions.value
    .filter((t) => isCrossProfileTransfer(t) && t.ownerId !== perspectiveUid.value)
    .reduce((s, t) => s + amountInBase(t), 0)
})

const expenseTotal = computed(
  () =>
    periodTransactions.value.filter((t) => t.type === 'expense').reduce((s, t) => s + amountInBase(t), 0) +
    crossProfileTransferExpense.value,
)
const incomeTotal = computed(
  () =>
    periodTransactions.value.filter((t) => t.type === 'income').reduce((s, t) => s + amountInBase(t), 0) +
    crossProfileTransferIncome.value,
)
const netBalance = computed(() => incomeTotal.value - expenseTotal.value)
const savingsRatePct = computed(() =>
  incomeTotal.value > 0 ? Math.max(0, Math.min(100, Math.round((netBalance.value / incomeTotal.value) * 100))) : 0,
)

/** Expense/income (already converted to the shown currency, see amountInBase) for a slice of transactions, folding in cross-profile transfers the same way the period totals do. */
function expenseIncomeOf(list: Transaction[]): { expense: number; income: number } {
  const uid = perspectiveUid.value
  const expense =
    list.filter((t) => t.type === 'expense').reduce((s, t) => s + amountInBase(t), 0) +
    (uid ? list.filter((t) => isCrossProfileTransfer(t) && t.ownerId === uid).reduce((s, t) => s + amountInBase(t), 0) : 0)
  const income =
    list.filter((t) => t.type === 'income').reduce((s, t) => s + amountInBase(t), 0) +
    (uid ? list.filter((t) => isCrossProfileTransfer(t) && t.ownerId !== uid).reduce((s, t) => s + amountInBase(t), 0) : 0)
  return { expense, income }
}

// Net balance of the previous calendar period (the one the "‹" chevron would
// show — see period.previousRange) — powers the "vs previous period" delta on
// the balance block. Meaningless for "all time" (nothing precedes it).
const previousNetBalance = computed(() => {
  const range = period.previousRange
  if (!range) return null
  const { expense, income } = expenseIncomeOf(transactions.forPeriod(range.start, range.end))
  return income - expense
})

const balanceDeltaPct = computed(() => {
  const prev = previousNetBalance.value
  if (prev == null || prev === 0) return null
  return Math.round(((netBalance.value - prev) / Math.abs(prev)) * 100)
})

const ONE_DAY_MS = 24 * 60 * 60 * 1000

// How many days the current period spans — used for the daily/weekly average
// tiles below. Works for every granularity: 1 for a day, 7 for a week, ~30
// for a month, ~365 for a year. "All" has no natural length, so it falls
// back to the span of whatever data actually exists (or 1, if there's none).
const periodDays = computed(() => {
  if (period.granularity === 'all') {
    if (!transactions.all.length) return 1
    const dates = transactions.all.map((t) => t.date)
    return Math.max(1, Math.round((Math.max(...dates) - Math.min(...dates)) / ONE_DAY_MS) + 1)
  }
  return Math.max(1, Math.round((period.end - period.start) / ONE_DAY_MS) + 1)
})

/**
 * Per-granularity chart bars: a daily bar-per-day chart doesn't generalize to
 * a "Рік"/"Все" view (365+ daily bars would be unreadable), so Year
 * aggregates one bar per month and All aggregates one bar per calendar year
 * that actually has data. "Day" has nothing to break a single day down
 * into, so it renders no bars at all (the chart card is hidden for it).
 */
const periodBars = computed<PeriodBar[]>(() => {
  if (period.granularity === 'day') return []

  if (period.granularity === 'week' || period.granularity === 'month') {
    const bars: PeriodBar[] = []
    const cursor = new Date(period.start)
    while (cursor.getTime() <= period.end) {
      const dayStart = new Date(cursor).setHours(0, 0, 0, 0)
      const dayEnd = new Date(cursor).setHours(23, 59, 59, 999)
      const dayTx = periodTransactions.value.filter((t) => t.date >= dayStart && t.date <= dayEnd)
      const { expense, income } = expenseIncomeOf(dayTx)
      bars.push({
        key: dayStart,
        label: String(cursor.getDate()),
        tooltipLabel: `${cursor.getDate()} ${MONTHS_SHORT[cursor.getMonth()]}`,
        expense,
        income,
      })
      cursor.setDate(cursor.getDate() + 1)
    }
    return bars
  }

  if (period.granularity === 'year') {
    const bars: PeriodBar[] = []
    for (let m = 0; m < 12; m++) {
      const monthStart = startOfMonth(period.year, m)
      const monthEnd = endOfMonth(period.year, m)
      const monthTx = periodTransactions.value.filter((t) => t.date >= monthStart && t.date <= monthEnd)
      const { expense, income } = expenseIncomeOf(monthTx)
      bars.push({
        key: m,
        label: MONTHS_SHORT[m],
        tooltipLabel: `${MONTHS_SHORT[m]} ${period.year}`,
        expense,
        income,
      })
    }
    return bars
  }

  // 'all' — one bar per calendar year that has at least one transaction.
  const years = Array.from(new Set(transactions.all.map((t) => new Date(t.date).getFullYear()))).sort((a, b) => a - b)
  return years.map((y) => {
    const yearStart = new Date(y, 0, 1, 0, 0, 0, 0).getTime()
    const yearEnd = new Date(y, 11, 31, 23, 59, 59, 999).getTime()
    const yearTx = transactions.all.filter((t) => t.date >= yearStart && t.date <= yearEnd)
    const { expense, income } = expenseIncomeOf(yearTx)
    return {
      key: y,
      label: String(y),
      tooltipLabel: String(y),
      expense,
      income,
    }
  })
})

// The active-kind counterpart of expenseTotal/incomeTotal.
const activeTotal = computed(() => (kind.value === 'income' ? incomeTotal.value : expenseTotal.value))
const transactionCount = computed(() => periodTransactions.value.filter((t) => t.type === kind.value).length)
const avgPerTransaction = computed(() => (transactionCount.value > 0 ? activeTotal.value / transactionCount.value : 0))

const dailyAvg = computed(() => activeTotal.value / periodDays.value)
const weeklyAvg = computed(() => (activeTotal.value / periodDays.value) * 7)
// expenseTotal/incomeTotal/netBalance are already in the shown currency
// (every per-transaction sum above goes through amountInBase) — kept as
// their own computed refs (rather than used directly) only because
// useCountUp needs a distinct ref per animated value.
const displayExpenseTotal = computed(() => expenseTotal.value)
const displayIncomeTotal = computed(() => incomeTotal.value)
const displayNetBalance = computed(() => netBalance.value)

const animatedExpenseTotal = useCountUp(displayExpenseTotal)
const animatedIncomeTotal = useCountUp(displayIncomeTotal)
const animatedNetBalance = useCountUp(displayNetBalance)

const periodTotalLabel = computed(() => t(PERIOD_TOTAL_LABEL_KEY[period.granularity]))

/**
 * The active kind's operations summed per top-level category, and within it
 * per subcategory ('' = filed under the category itself, no subcategory).
 */
const categorySums = computed(() => {
  const sums = new Map<string, { total: number; subs: Map<string, number> }>()
  for (const t of periodTransactions.value) {
    if (t.type !== kind.value || !t.categoryId) continue
    const amount = amountInBase(t)
    let entry = sums.get(t.categoryId)
    if (!entry) sums.set(t.categoryId, (entry = { total: 0, subs: new Map() }))
    entry.total += amount
    const subKey = t.subcategoryId ?? ''
    entry.subs.set(subKey, (entry.subs.get(subKey) ?? 0) + amount)
  }
  return sums
})

/**
 * A category's period total split by subcategory, largest first — what its
 * ranking row unfolds into and its sheet lists. Operations filed under the
 * category itself get a "Без підкатегорії" row, so the parts add up to the
 * whole. Empty when no subcategory had anything this period.
 */
function subcategoryRows(categoryId: string): RankRow[] {
  const entry = categorySums.value.get(categoryId)
  if (!entry || ![...entry.subs.keys()].some((id) => id)) return []
  const parent = categories.byId(categoryId)
  return [...entry.subs]
    .map(([subId, amount]): RankRow => {
      if (!subId) {
        return {
          id: `${categoryId}:none`,
          name: t('overview.noSubcategory'),
          icon: parent?.icon ?? 'mdiHelpCircleOutline',
          color: parent?.color ?? '#9a9a9e',
          amount,
          static: true,
        }
      }
      const c = categories.byId(subId)
      return { id: subId, name: c?.name ?? '—', icon: c?.icon ?? 'mdiHelpCircleOutline', color: c?.color ?? '#9a9a9e', amount }
    })
    .sort((a, b) => b.amount - a.amount)
}

/** The active kind's category ranking (top 8), each row carrying its subcategories. */
const activeRanking = computed<RankRow[]>(() => {
  const entries: RankRow[] = [...categorySums.value].map(([id, { total }]) => {
    const c = categories.byId(id)
    return {
      id,
      name: c?.name ?? '—',
      icon: c?.icon ?? 'mdiHelpCircleOutline',
      color: c?.color ?? '#9a9a9e',
      amount: total,
      children: subcategoryRows(id),
    }
  })
  // Transfers have no category of their own, so a cross-profile transfer
  // sent/received gets its own pseudo-entry here instead of silently disappearing.
  const transferAmount = kind.value === 'expense' ? crossProfileTransferExpense.value : crossProfileTransferIncome.value
  if (transferAmount > 0) {
    entries.push({
      id: TRANSFERS_ID,
      name: transferCategoryLabel(),
      icon: TRANSFER_CATEGORY_ICON,
      color: TRANSFER_CATEGORY_COLOR,
      amount: transferAmount,
    })
  }
  return entries.sort((a, b) => b.amount - a.amount).slice(0, 8)
})

// ---------- Category sheet (tap on a ranking row) ----------

// Kept after closing, so the sheet's content stays put while it slides away.
const detailId = ref<string | null>(null)
const detailOpen = ref(false)

function openCategoryDetail(id: string) {
  detailId.value = id
  detailOpen.value = true
}

/** Which of the active kind's operations a ranking row stands for. */
function rowMatcher(id: string): (t: Transaction) => boolean {
  if (id === TRANSFERS_ID) {
    const uid = perspectiveUid.value
    const sent = kind.value === 'expense'
    return (t) => !!uid && isCrossProfileTransfer(t) && (t.ownerId === uid) === sent
  }
  const isSub = !!categories.byId(id)?.parentId
  return (t) => t.type === kind.value && (isSub ? t.subcategoryId === id : t.categoryId === id)
}

const categoryDetail = computed<CategoryStatsDetail | null>(() => {
  const id = detailId.value
  if (!id) return null
  const matches = rowMatcher(id)
  const stats = periodStats(periodTransactions.value, matches, amountInBase)
  // The calendar period the "‹" chevron would show — see period.previousRange.
  const range = period.previousRange
  const previousTotal = range ? periodStats(transactions.forPeriod(range.start, range.end), matches, amountInBase).total : null
  const common = { ...stats, id, previousTotal, deltaPct: changePct(stats.total, previousTotal) }
  if (id === TRANSFERS_ID) {
    return {
      ...common,
      name: transferCategoryLabel(),
      icon: TRANSFER_CATEGORY_ICON,
      color: TRANSFER_CATEGORY_COLOR,
      parentName: null,
      isTransfers: true,
      sharePct: activeTotal.value > 0 ? Math.round((stats.total / activeTotal.value) * 100) : 0,
      subcategories: [],
    }
  }
  const c = categories.byId(id)
  const parent = c?.parentId ? categories.byId(c.parentId) : undefined
  const whole = parent ? (categorySums.value.get(parent.id)?.total ?? 0) : activeTotal.value
  return {
    ...common,
    name: c?.name ?? '—',
    icon: c?.icon ?? 'mdiHelpCircleOutline',
    color: c?.color ?? '#9a9a9e',
    parentName: parent?.name ?? null,
    isTransfers: false,
    sharePct: whole > 0 ? Math.round((stats.total / whole) * 100) : 0,
    subcategories: parent ? [] : subcategoryRows(id),
  }
})

function viewDetailOperations(id: string) {
  detailOpen.value = false
  openCategoryOperations(id)
}

// Closing the sheet and opening the next popup in the same tick coalesces
// both into one Vue flush — see App.vue's comment above
// handleTransactionDeleteRequest for why that can crash the patcher.
async function addOperationFromDetail(id: string) {
  detailOpen.value = false
  await nextTick()
  if (id === TRANSFERS_ID) popups.openTransactionForm({ presetType: 'transfer' })
  else popups.openTransactionForm({ presetCategoryId: id })
}

async function openTransactionFromDetail(tx: Transaction) {
  detailOpen.value = false
  await nextTick()
  popups.openTransactionForm({ transaction: tx })
}

// Tags are optional and many-to-many (see types/models.ts's Tag) — an
// operation carrying two tags counts its full amount toward both, so unlike
// rankingFor above these rows don't add up to expenseTotal/incomeTotal and
// aren't shown as a donut (a "parts of a whole" chart would misrepresent
// that overlap). A plain ranked list is still a meaningful "what am I
// spending/earning under this label" view.
const TAG_ICON = 'mdiTagOutline'
function tagRankingFor(kind: CategoryKind) {
  const rows: Record<string, number> = {}
  for (const t of periodTransactions.value) {
    if (t.type !== kind || !t.tagIds?.length) continue
    const amount = amountInBase(t)
    for (const tagId of t.tagIds) rows[tagId] = (rows[tagId] ?? 0) + amount
  }
  return Object.entries(rows)
    .map(([id, amount]) => {
      const tg = tags.byId(id)
      return { id, name: tg?.name ?? '—', icon: TAG_ICON, color: tg?.color ?? '#9a9a9e', amount }
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8)
}
const activeTagRanking = computed(() => tagRankingFor(kind.value))

function openTagOperations(tagId: string) {
  router.push({ path: '/operations', query: { tag: tagId } })
}
</script>

<template>
  <!-- The top-row/balance-card summary is shown before the toggle, not
       inside its slot, so both totals and the balance stay visible
       whichever side is currently open — same reasoning as
       BudgetDataView.vue's own .plan-summary. -->
  <div class="top-row">
    <div class="stat-tile expense">
      <span class="stat-label">{{ t('overview.expenses') }}</span>
      <span class="stat-value" :title="displayCurrency.approximate ? t('common.approximateTotalHint') : undefined">{{ formatMoneyApprox(animatedExpenseTotal, displayCurrency.code, displayCurrency.approximate) }}</span>
    </div>
    <div class="stat-tile income">
      <span class="stat-label">{{ t('overview.income') }}</span>
      <span class="stat-value" :title="displayCurrency.approximate ? t('common.approximateTotalHint') : undefined">{{ formatMoneyApprox(animatedIncomeTotal, displayCurrency.code, displayCurrency.approximate) }}</span>
    </div>
  </div>

  <div class="balance-card">
    <div class="balance-text">
      <span class="stat-label">{{ t('overview.balance') }}</span>
      <span class="balance-value" :class="{ negative: netBalance < 0 }">
        {{ formatMoneyApprox(animatedNetBalance, displayCurrency.code, displayCurrency.approximate) }}
      </span>
      <span v-if="balanceDeltaPct !== null" class="balance-delta" :class="balanceDeltaPct >= 0 ? 'up' : 'down'">
        <MdiIcon :name="balanceDeltaPct >= 0 ? 'mdiTrendingUp' : 'mdiTrendingDown'" :size="14" />
        {{ t('overview.vsPreviousPeriod', { pct: Math.abs(balanceDeltaPct) }) }}
      </span>
    </div>
    <div class="savings-col">
      <div class="savings-ring" :style="{ '--pct': savingsRatePct }">
        <span>{{ savingsRatePct }}%</span>
      </div>
      <span class="savings-label">{{ t('overview.savings') }}</span>
    </div>
  </div>

  <Segmented
    class="type-toggle"
    :model-value="kind"
    :options="kindOptions"
    @update:model-value="(v) => (kind = v as CategoryKind)"
  >
    <!-- One panel, reactive to `kind` — same recipe as CategoriesDataView.vue's
         ring/grid and BudgetDataView.vue's section-header/rows: single markup
         driven by the toggle, wrapped in Segmented's slot so switching sides
         gets its slide/fade transition instead of two mirrored v-if blocks.
         .panel-stack spaces its cards the same way AccountsView.vue's own
         .list does (gap: 10px) — the panel div itself has no such gap, so
         without this its children would stack flush against each other. -->
    <div class="panel-stack">
      <!-- The charts are not keyed on the period: paging through periods hands
           the same ECharts instance new data, instead of disposing it and
           building a new one (canvas and all) on every slide. -->
      <div v-if="periodBars.length" class="card">
        <ExpenseIncomeChart
          :kind="kind"
          :bars="periodBars"
          :currency="displayCurrency.code"
        />
      </div>

      <div class="metric-row">
        <div class="metric">
          <span class="metric-label">{{ t('overview.dayAvg') }}</span>
          <span class="metric-value">{{ formatMoney(dailyAvg, displayCurrency.code) }}</span>
        </div>
        <div class="metric">
          <span class="metric-label">{{ t('overview.weekAvg') }}</span>
          <span class="metric-value">{{ formatMoney(weeklyAvg, displayCurrency.code) }}</span>
        </div>
        <div class="metric">
          <span class="metric-label">{{ periodTotalLabel }}</span>
          <span class="metric-value">{{ formatMoney(activeTotal, displayCurrency.code) }}</span>
        </div>
      </div>

      <div class="metric-row">
        <div class="metric">
          <span class="metric-label">{{ t('overview.transactionCount') }}</span>
          <span class="metric-value">{{ transactionCount }}</span>
        </div>
        <div class="metric">
          <span class="metric-label">{{ t(kind === 'income' ? 'overview.avgIncome' : 'overview.avgReceipt') }}</span>
          <span class="metric-value">{{ formatMoney(avgPerTransaction, displayCurrency.code) }}</span>
        </div>
      </div>

      <div class="card">
        <h3 class="section-title">
          {{ t('overview.categoriesTitle', { type: t(kind === 'income' ? 'overview.income' : 'overview.expenses') }) }}
        </h3>
        <CategoryDonutChart :segments="activeRanking" :currency="displayCurrency.code" />
        <!-- Keyed on the period, unlike the charts: a new period's rows come in
             with the page's own slide, while patching them in place would have
             the list's TransitionGroup measure every row before and after (forced
             layouts) right as that slide starts. -->
        <CategoryRankList
          :key="`rank-${period.granularity}-${period.start}`"
          :rows="activeRanking"
          :total="activeTotal"
          :currency="displayCurrency.code"
          @select="openCategoryDetail"
        />
      </div>

      <div v-if="activeTagRanking.length" class="card">
        <h3 class="section-title">
          {{ t('overview.tagsTitle', { type: t(kind === 'income' ? 'overview.income' : 'overview.expenses') }) }}
        </h3>
        <CategoryRankList
          :key="`tags-${period.granularity}-${period.start}`"
          :rows="activeTagRanking"
          :currency="displayCurrency.code"
          @select="openTagOperations"
        />
      </div>
    </div>
  </Segmented>

  <PageFab v-if="!viewAs.isReadOnly" :preset-type="kind" />

  <CategoryStatsModal
    :open="detailOpen"
    :detail="categoryDetail"
    :kind="kind"
    :currency="displayCurrency.code"
    :readonly="viewAs.isReadOnly"
    @close="detailOpen = false"
    @select="openCategoryDetail"
    @view-operations="viewDetailOperations"
    @add-operation="addOperationFromDetail"
    @open-transaction="openTransactionFromDetail"
  />
</template>

<style lang="scss" scoped>
/* .card, .section-title and the .metric tiles are global — see DESIGN.md. */
.panel-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.top-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

/* Hero totals: tinted with their money color instead of a white card. */
.stat-tile {
  border-radius: var(--radius-md);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.stat-tile.expense {
  background: color-mix(in srgb, var(--expense) 14%, transparent);
}
.stat-tile.income {
  background: color-mix(in srgb, var(--income) 14%, transparent);
}

.stat-label {
  font-size: var(--fs-caption);
  color: var(--text-secondary);
}

.stat-value {
  font-size: var(--fs-headline);
  font-weight: 700;
}

.stat-tile.expense .stat-value {
  color: var(--expense);
}
.stat-tile.income .stat-value {
  color: var(--income);
}

@property --pct {
  syntax: '<number>';
  inherits: true;
  initial-value: 0;
}

.balance-card {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 12px;
  background: var(--surface);
  border-radius: var(--radius-md);
  padding: 16px;
  box-shadow: var(--shadow-sm);
}

.balance-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.balance-value {
  font-size: var(--fs-title-lg);
  font-weight: 700;
  color: var(--income);
}
.balance-value.negative {
  color: var(--expense);
}

.balance-delta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-caption);
  font-weight: 600;
  color: var(--text-muted);
}
.balance-delta.up {
  color: var(--income);
}
.balance-delta.down {
  color: var(--expense);
}

.savings-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.savings-ring {
  --pct: 0;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-caption);
  font-weight: 700;
  color: var(--text-primary);
  background: conic-gradient(var(--income) calc(var(--pct) * 1%), var(--surface-2) 0);
  position: relative;
  @include transition(--pct, var(--dur-emphasis));
}

.savings-ring::after {
  content: '';
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  background: var(--surface);
}

.savings-ring span {
  position: relative;
  z-index: 1;
}

.savings-label {
  font-size: var(--fs-caption-sm);
  color: var(--text-muted);
}

// The category cards stack a donut and its ranked list under one shared
// title (see the categoriesTitle cards above) — both are separate child
// components, so this spaces their root elements apart the same way `gap`
// would if they were plain siblings in one flex/grid container.
.card > .chart-wrap + .rank-list {
  margin-top: 16px;
}
</style>


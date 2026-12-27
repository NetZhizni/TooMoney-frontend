<script setup lang="ts">
  import { computed, nextTick, ref, watch } from 'vue'
  import type { ComponentPublicInstance } from 'vue'
  import { useRouter } from 'vue-router'
  import { useCategoriesStore } from '../stores/categories'
  import { useTransactionsStore } from '../stores/transactions'
  import { useBudgetsStore } from '../stores/budgets'
  import { usePeriodStore } from '../stores/period'
  import { useSettingsStore } from '../stores/settings'
  import { useViewAsStore } from '../stores/viewAs'
  import { usePopupsStore } from '../stores/popups'
  import { useAmountInBase } from '../composables/useAmountInBase'
  import { useCategoryBudgets, type CategoryBudgetFigures } from '../composables/useCategoryBudgets'
  import { useReorder } from '../composables/useReorder'
  import SpendingRing from '../components/categories/SpendingRing.vue'
  import CategoryTile from '../components/categories/CategoryTile.vue'
  import CategoryFormModal from '../components/categories/CategoryFormModal.vue'
  import CategoryDetailModal from '../components/categories/CategoryDetailModal.vue'
  import MdiIcon from '../components/common/MdiIcon.vue'
  import PageFab from '../components/common/PageFab.vue'
  import ReorderControls from '../components/common/ReorderControls.vue'
  import Segmented from '../components/common/Segmented.vue'
  import {
    isCrossProfileTransfer,
    transferCategoryLabel,
    TRANSFER_CATEGORY_ICON,
    TRANSFER_CATEGORY_COLOR,
  } from '../utils/transferAnalytics'
  import { budgetProgress, type BudgetProgress } from '../utils/budget'
  import { formatMoney } from '../utils/format'
  import { pinLeavingRect, snapshotListRects } from '../utils/listTransition'
  import { seedDefaultCategoriesNow } from '../db/seed'
  import { useAuthStore } from '../stores/auth'
  import { t } from '../i18n'
  import type { Category, CategoryKind } from '../types/models'

  const categories = useCategoriesStore()
  const authStore = useAuthStore()
  const transactions = useTransactionsStore()
  const budgets = useBudgetsStore()
  const period = usePeriodStore()
  const settings = useSettingsStore()
  const viewAs = useViewAsStore()
  const popups = usePopupsStore()
  const router = useRouter()
  // Every amount on this page is in the currency chosen in "Показувати суми
  // в…" (the base currency) — the ring, each tile, a category's own details —
  // whatever currency each category or operation is in. See useAmountInBase
  // for when a figure is exact and when it's converted. A budget's remaining
  // figure is the exception: it's in the currency the budget was set in (see
  // useCategoryBudgets).
  const baseCurrency = useAmountInBase()
  const categoryBudgets = useCategoryBudgets(baseCurrency)
  const amountInBase = baseCurrency.amountInBase
  const readOnly = computed(() => viewAs.isReadOnly)

  const kind = ref<CategoryKind>('expense')
  const kindOptions = computed(() => [
    { value: 'expense', label: t('categories.expense') },
    { value: 'income', label: t('categories.income') },
  ])

  const periodTransactions = computed(() => transactions.forPeriod(period.start, period.end))

  // The uid a cross-profile transfer is being judged "sent" vs "received" from
  // — the profile currently being browsed (self by default). In "Всі" mode
  // there's no single perspective left to sort by, so cross-profile transfers
  // are excluded there entirely (they're just money moving within the family,
  // not a real expense/income for the household as a whole).
  const perspectiveUid = computed(() => (viewAs.mode === 'all' ? null : viewAs.effectiveUid))

  // Cross-profile transfers count as income/expense here too (same-profile
  // ones stay excluded) — see utils/transferAnalytics.ts.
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
  const transferTileAmount = computed(() =>
    kind.value === 'expense' ? crossProfileTransferExpense.value : crossProfileTransferIncome.value,
  )

  /**
   * categoryId/subcategoryId -> summed amount for the active period, in the
   * shown ("Показувати суми в…") currency — one currency for every category,
   * so the tiles, the ring's slices and its center total all add up, however
   * many currencies a category's operations were recorded in.
   */
  const directTotals = computed(() => {
    const map: Record<string, number> = {}
    for (const t of periodTransactions.value) {
      const id = t.subcategoryId ?? t.categoryId
      if (!id) continue
      map[id] = (map[id] ?? 0) + amountInBase(t)
    }
    return map
  })

  /** Rolled up: a top-level category's total includes all its subcategories. */
  const rolledTotals = computed(() => {
    const map: Record<string, number> = { ...directTotals.value }
    for (const top of categories.all.filter((c) => c.parentId === null)) {
      const kids = categories.childrenOf(top.id, true)
      const kidsSum = kids.reduce((s, k) => s + (directTotals.value[k.id] ?? 0), 0)
      map[top.id] = (map[top.id] ?? 0) + kidsSum
    }
    return map
  })

  const expenseTotal = computed(
    () =>
      periodTransactions.value
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + amountInBase(t), 0) +
      crossProfileTransferExpense.value,
  )
  const incomeTotal = computed(
    () =>
      periodTransactions.value
        .filter((t) => t.type === 'income')
        .reduce((s, t) => s + amountInBase(t), 0) +
      crossProfileTransferIncome.value,
  )

  // Budgets are always monthly (see utils/budget.ts's month-key section), but
  // recalculated for whatever period granularity this page is showing (see
  // proratedBudgetAmount) rather than only ever comparing spend to a flat
  // monthly limit — a week or day view compares against that week/day's own
  // slice of the month's budget, a year/all-time view against the sum of
  // whatever was actually set.
  //
  // In "Всі" mode `budgets.all` already holds every family member's rows for
  // any given month (see stores/budgets.ts's collection query) — summed per
  // category (see useCategoryBudgets), so the ring/remaining-label reflect the
  // whole family's combined budget rather than whichever member's row
  // happened to be seen last (self/other-member modes only ever have one row
  // per category, so the sum is a no-op there).
  const budgetFiguresByCategory = computed<Record<string, CategoryBudgetFigures>>(() => {
    const map: Record<string, CategoryBudgetFigures> = {}
    for (const categoryId of new Set(budgets.all.map((b) => b.categoryId))) {
      const figures = categoryBudgets.figuresFor(categoryId, periodTransactions.value, rolledTotals.value[categoryId] ?? 0)
      if (figures) map[categoryId] = figures
    }
    return map
  })

  const budgetProgressByCategory = computed<Record<string, BudgetProgress>>(() => {
    const map: Record<string, BudgetProgress> = {}
    for (const [categoryId, f] of Object.entries(budgetFiguresByCategory.value)) {
      const p = budgetProgress(f.spent, f.amount)
      if (p) map[categoryId] = p
    }
    return map
  })

  function budgetLabel(categoryId: string): string | undefined {
    const f = budgetFiguresByCategory.value[categoryId]
    if (!f) return undefined
    return t('categories.budgetLabel', {
      spent: formatMoney(f.spent, f.currency),
      amount: formatMoney(f.amount, f.currency),
    })
  }

  // Includes archived categories too (via includeArchived=true) — archiving only
  // hides a category from active pickers, it must never make the ring's slices
  // stop summing to the total shown in its center. Follows the active
  // Витрати/Доходи toggle — a cross-profile transfer has no real category, so
  // it gets its own slice too, on whichever side (sent = expense, received =
  // income) it actually counts on — otherwise the ring would visibly
  // under-represent the active kind's total.
  const ringSegments = computed(() => {
    const segs = categories
      .topLevel(kind.value, true)
      .map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        amount: rolledTotals.value[c.id] ?? 0,
      }))
    const transferAmount =
      kind.value === 'expense'
        ? crossProfileTransferExpense.value
        : crossProfileTransferIncome.value
    if (transferAmount > 0) {
      segs.push({
        id: '__transfers__',
        name: transferCategoryLabel(),
        color: TRANSFER_CATEGORY_COLOR,
        amount: transferAmount,
      })
    }
    return segs.sort((a, b) => b.amount - a.amount)
  })

  const visibleTop = computed(() => categories.topLevel(kind.value))

  // The grid in the user's own order: the family's one order, BudgetDataView.vue's too.
  const reorder = useReorder<Category>({
    items: () => visibleTop.value,
    layout: 'grid',
    nameOf: (c) => c.name,
    enabled: () => !readOnly.value,
    save: categories.reorder,
  })

  // Reachable after "Очистити всі категорії" in Settings (see
  // SettingsModal.vue) — offers the same reseed action right where the
  // resulting empty grid is actually seen, instead of only in Settings.
  const seedingDefaults = ref(false)
  async function handleSeedDefaults() {
    seedingDefaults.value = true
    try {
      await seedDefaultCategoriesNow(authStore.uid!)
    } finally {
      seedingDefaults.value = false
    }
  }

  // Archived top-level categories, shown collapsed below the active grid so
  // they stay reachable (to unarchive or inspect past spend) without cluttering
  // the main list — same pattern as AccountsView's "Архівовані рахунки".
  const showArchived = ref(false)
  const archivedTop = computed(() =>
    categories.topLevel(kind.value, true).filter((c) => c.archived),
  )

  // Snapshots every tile's rect right before Vue touches the DOM, so
  // pinLeavingRect (see listTransition.ts) has a pre-removal rect to pin a
  // leaving tile to even when several tiles leave in the same patch (e.g.
  // toggling Витрати/Доходи swaps the whole grid at once). This can't be an
  // `onBeforeUpdate` on this component: the `v-for` lives inside
  // TransitionGroup's slot, so the reactive read of `reorder.list` is tracked by
  // TransitionGroup's own render effect, not this component's — this
  // component's `onBeforeUpdate` simply never fires for it. `watch` (default
  // "pre" flush) subscribes directly to the sources instead, so it fires
  // before any DOM patch regardless of which component's render effect ends
  // up owning the dependency.
  const tileGroupRef = ref<ComponentPublicInstance | null>(null)
  watch([() => reorder.list, transferTileAmount, () => reorder.active], () => snapshotListRects(tileGroupRef.value?.$el))

  // --- modals ---
  const showForm = ref(false)
  const formCategory = ref<Category | null>(null)
  const formDefaultParent = ref<string | null>(null)
  const detailCategory = ref<Category | null>(null)

  function openCreate() {
    formCategory.value = null
    formDefaultParent.value = null
    showForm.value = true
  }

  function openDetail(c: Category) {
    detailCategory.value = c
  }

  // Closing the detail sheet and opening the next popup in the same tick
  // coalesces both into one Vue flush — see App.vue's comment above
  // handleTransactionDeleteRequest for why that can crash the patcher. Same
  // for openAddOperation below.
  async function openEditFromDetail(c: Category) {
    detailCategory.value = null
    await nextTick()
    formCategory.value = c
    formDefaultParent.value = null
    showForm.value = true
  }

  async function openAddSubcategory(parent: Category) {
    detailCategory.value = null
    await nextTick()
    formCategory.value = null
    formDefaultParent.value = parent.id
    showForm.value = true
  }

  /**
   * After creating (not editing) a category, jump straight to its detail sheet —
   * proves the create actually worked, and lets the user immediately add
   * subcategories/operations.
   */
  function handleCategorySaved(saved: Category) {
    showForm.value = false
    const wasCreate = !formCategory.value
    formCategory.value = null
    if (!wasCreate) return
    if (kind.value !== saved.kind) kind.value = saved.kind
    if (saved.parentId) {
      const parent = categories.byId(saved.parentId)
      if (parent) detailCategory.value = parent
    } else {
      detailCategory.value = saved
    }
  }

  async function handleArchive() {
    if (!formCategory.value) return
    await categories.setArchived(formCategory.value.id, !formCategory.value.archived)
    showForm.value = false
  }

  function handleDeleteRequest() {
    const category = formCategory.value
    if (!category) return
    showForm.value = false
    popups.confirmDialog({
      title: t('categories.deleteTitle'),
      message: t('categories.deleteMessage', { name: category.name }),
      confirmLabel: t('common.delete'),
      danger: true,
      onConfirm: async () => {
        // Throws if an operation under it arrived since the form checked (see
        // CategoryFormModal.vue's requestDelete) — the category then just stays.
        try {
          await categories.remove(category.id)
        } finally {
          popups.closeConfirm()
        }
      },
    })
  }

  function openOperationsFiltered(category: Category) {
    detailCategory.value = null
    router.push({ path: '/operations', query: { category: category.id } })
  }

  async function openAddOperation(category: Category) {
    detailCategory.value = null
    await nextTick()
    popups.openTransactionForm({ presetCategoryId: category.id })
  }
</script>

<template>
  <Segmented
    class="kind-toggle"
    :model-value="kind"
    :options="kindOptions"
    @update:model-value="(v) => (kind = v as CategoryKind)"
  >
    <SpendingRing
      :segments="ringSegments"
      :expense-total="expenseTotal"
      :income-total="incomeTotal"
      :currency="settings.baseCurrency"
      :kind="kind"
      :approximate="baseCurrency.approximate"
    />

    <TransitionGroup
      ref="tileGroupRef"
      tag="div"
      name="tile"
      class="grid"
      v-bind="reorder.listProps"
      @before-leave="pinLeavingRect"
    >
      <CategoryTile
        v-for="c in reorder.list"
        :key="c.id"
        :data-reorder-id="c.id"
        :reordering="reorder.active"
        :name="c.name"
        :icon="c.icon"
        :color="c.color"
        :amount="rolledTotals[c.id] ?? 0"
        :currency="settings.baseCurrency"
        :budget="budgetProgressByCategory[c.id] ?? null"
        :budget-currency="budgetFiguresByCategory[c.id]?.currency"
        :budget-label="budgetLabel(c.id)"
        :kind="kind"
        @click="openDetail(c)"
      />
      <CategoryTile
        v-if="transferTileAmount > 0 && !reorder.active"
        key="__transfers__"
        :name="transferCategoryLabel()"
        :icon="TRANSFER_CATEGORY_ICON"
        :color="TRANSFER_CATEGORY_COLOR"
        :amount="transferTileAmount"
        :currency="settings.baseCurrency"
        @click="router.push('/operations')"
      />
    </TransitionGroup>
    <ReorderControls :reorder="reorder" />

    <div
      v-if="!categories.all.length && !readOnly"
      class="empty-state"
    >
      <p class="empty">{{ t('categories.empty') }}</p>
      <button class="btn btn-secondary" :disabled="seedingDefaults" @click="handleSeedDefaults">
        {{ seedingDefaults ? t('layout.settings.seedingCategories') : t('layout.settings.seedCategoriesButton') }}
      </button>
    </div>

    <div
      v-if="archivedTop.length && !reorder.active"
      class="archived-section"
    >
      <button
        class="archived-toggle"
        @click="showArchived = !showArchived"
      >
        <MdiIcon
          :name="showArchived ? 'mdiChevronUp' : 'mdiChevronDown'"
          :size="18"
        />
        {{ t('categories.archivedToggle', { count: archivedTop.length }) }}
      </button>
      <div
        v-if="showArchived"
        class="grid"
      >
        <CategoryTile
          v-for="c in archivedTop"
          :key="c.id"
          :name="c.name"
          :icon="c.icon"
          :color="c.color"
          :amount="rolledTotals[c.id] ?? 0"
          :currency="settings.baseCurrency"
          :budget="budgetProgressByCategory[c.id] ?? null"
          :budget-currency="budgetFiguresByCategory[c.id]?.currency"
          :budget-label="budgetLabel(c.id)"
          :kind="kind"
          @click="openDetail(c)"
        />
      </div>
    </div>
  </Segmented>

  <PageFab
    v-if="!readOnly"
    :actions="[{ label: t('categories.form.newTitle'), icon: 'mdiShapePlusOutline', run: openCreate }]"
    :reorder="reorder"
    :reorder-note="t('reorder.shared')"
    :preset-type="kind"
  />

  <CategoryFormModal
    :open="showForm"
    :category="formCategory"
    :default-kind="kind"
    :default-parent-id="formDefaultParent"
    @close="showForm = false"
    @saved="handleCategorySaved"
    @archived="handleArchive"
    @deleted="handleDeleteRequest"
  />

  <CategoryDetailModal
    :open="!!detailCategory"
    :category="detailCategory"
    :totals="rolledTotals"
    :currency="settings.baseCurrency"
    :readonly="readOnly"
    @close="detailCategory = null"
    @edit="openEditFromDetail"
    @add-subcategory="openAddSubcategory"
    @editSubcategory="openEditFromDetail"
    @view-operations="openOperationsFiltered"
    @add-operation="openAddOperation"
  />
</template>

<style lang="scss" scoped>
  /* .empty-state and .archived-* are global (see DESIGN.md). */
  .grid {
    position: relative;
    display: grid;
    grid-template-columns: repeat(auto-fill, 85px);
    justify-content: space-around;
    justify-items: center;
    align-items: center;
    align-content: center;
    gap: 14px 4px;
  }

  .tile-move,
  .tile-enter-active,
  .tile-leave-active {
    @include transition((transform, opacity), var(--dur-base));
  }
  .tile-enter-from,
  .tile-leave-to {
    opacity: 0;
    transform: scale(0.85);
  }
  .tile-leave-active {
    /* position/size are pinned inline by pinLeavingRect() before this class
     applies — see @before-leave on the TransitionGroup above. */
    position: absolute;
  }
</style>


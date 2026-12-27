<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useTransactionsStore } from '../stores/transactions'
  import { useAccountsStore } from '../stores/accounts'
  import { useAllAccountsStore } from '../stores/allAccounts'
  import { useAllReceiptsStore } from '../stores/allReceipts'
  import { useProfilesStore } from '../stores/profiles'
  import { useCategoriesStore } from '../stores/categories'
  import { useTagsStore } from '../stores/tags'
  import { useViewAsStore } from '../stores/viewAs'
  import { usePeriodStore } from '../stores/period'
  import { usePopupsStore } from '../stores/popups'
  import { useServerStore } from '../stores/server'
  import { useSettingsStore } from '../stores/settings'
  import { useAuthStore } from '../stores/auth'
  import { useToastsStore } from '../stores/toasts'
  import { useBaseCurrency } from '../composables/useBaseCurrency'
  import { useLatestRun } from '../composables/useLatestRun'
  import { useLongPress } from '../composables/useLongPress'
  import { useTransactionActions } from '../composables/useTransactionActions'
  import { requestPeriodTransition } from '../composables/usePeriodTransition'
  import IconCircle from '../components/common/IconCircle.vue'
  import OptionListModal, { type ListOption } from '../components/common/OptionListModal.vue'
  import MdiIcon from '../components/common/MdiIcon.vue'
  import OwnerAvatar from '../components/common/OwnerAvatar.vue'
  import OperationsFilterModal, {
    type OperationsFilters,
  } from '../components/transactions/OperationsFilterModal.vue'
  import ReceiptCaptureModal from '../components/transactions/ReceiptCaptureModal.vue'
  import ReceiptGroupCard from '../components/transactions/ReceiptGroupCard.vue'
  import RecurringDueBanner from '../components/recurring/RecurringDueBanner.vue'
  import { useReceiptsStore } from '../stores/receipts'
  import { formatMoney, formatMoneyApprox, formatPercentDelta, dateFromKey, endOfDay, dayHeader, dayMonthLong, type CurrencyDisplayStyle } from '../utils/format'
  import { resolveCategoryCurrency } from '../utils/currencies'
  import { nativeSignedAmount, signedAmountInCurrency, toAmountCurrency } from '../utils/transactionAmounts'
  import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON } from '../utils/transferAnalytics'
  import { transferRowParts } from '../utils/transferRow'
  import { isMergeable as isMergeableTx, mergeBlocker, mergeKind } from '../utils/receiptMerge'
  import { exchangeGain, exchangeLeg, exchangeOf, exchangeShape, inEntryOrder, type ExchangeShape, type Money } from '../utils/exchange'
  import { roundMoney } from '../utils/money'
  import { atomically } from '../db/sync'
  import { currencyFractionDigits, receiptShortfall } from '../utils/receiptSplit'
  import { DUR_BASE_MS, DUR_EMPHASIS_MS, prefersReducedMotion } from '../utils/motion'
  import { parseLaunchAction } from '../utils/launchAction'
  import { t } from '../i18n'
  import type { Profile, Receipt, Transaction } from '../types/models'

  const transactions = useTransactionsStore()
  const accounts = useAccountsStore()
  const allAccounts = useAllAccountsStore()
  const allReceipts = useAllReceiptsStore()
  const receiptsStore = useReceiptsStore()
  const profiles = useProfilesStore()
  const categories = useCategoriesStore()
  const tagsStore = useTagsStore()
  const viewAs = useViewAsStore()
  const period = usePeriodStore()
  const popups = usePopupsStore()
  const server = useServerStore()
  const settings = useSettingsStore()
  const authStore = useAuthStore()
  const baseCurrency = useBaseCurrency()
  const route = useRoute()
  const router = useRouter()
  const readOnly = computed(() => viewAs.isReadOnly)

  // Optional ?category=<id> filter, arrived from "Операції за період" in a category's detail sheet.
  const filterCategoryId = computed(() =>
    typeof route.query.category === 'string' ? route.query.category : null,
  )
  const filterCategory = computed(() =>
    filterCategoryId.value ? categories.byId(filterCategoryId.value) : null,
  )

  function clearCategoryFilter() {
    router.replace({ path: '/operations' })
  }

  // Optional ?account=<id> filter, arrived from "Операції" in an account's detail sheet.
  const filterAccountId = computed(() =>
    typeof route.query.account === 'string' ? route.query.account : null,
  )
  const filterAccount = computed(() =>
    filterAccountId.value ? accounts.all.find((a) => a.id === filterAccountId.value) : null,
  )

  function clearAccountFilter() {
    router.replace({ path: '/operations' })
  }

  // Optional ?tag=<id> filter, arrived from "Витрати за тегами" on Overview.
  const filterTagId = computed(() =>
    typeof route.query.tag === 'string' ? route.query.tag : null,
  )
  const filterTag = computed(() =>
    filterTagId.value ? tagsStore.byId(filterTagId.value) : null,
  )

  function clearTagFilter() {
    router.replace({ path: '/operations' })
  }

  const showFilterModal = ref(false)
  const filters = ref<OperationsFilters>({
    accountIds: [],
    types: [],
    categoryIds: [],
    tagIds: [],
    minAmount: null,
    maxAmount: null,
    dateFrom: '',
    dateTo: '',
  })
  const hasCustomDateRange = computed(() => !!filters.value.dateFrom && !!filters.value.dateTo)
  const hasActiveFilters = computed(
    () =>
      filters.value.accountIds.length > 0 ||
      filters.value.types.length > 0 ||
      filters.value.categoryIds.length > 0 ||
      filters.value.tagIds.length > 0 ||
      filters.value.minAmount != null ||
      filters.value.maxAmount != null ||
      hasCustomDateRange.value,
  )
  const activeFilterCount = computed(() => {
    let n = 0
    if (filters.value.accountIds.length) n++
    if (filters.value.types.length) n++
    if (filters.value.categoryIds.length) n++
    if (filters.value.tagIds.length) n++
    if (filters.value.minAmount != null || filters.value.maxAmount != null) n++
    if (hasCustomDateRange.value) n++
    return n
  })

  function clearAllFilters() {
    filters.value = {
      accountIds: [],
      types: [],
      categoryIds: [],
      tagIds: [],
      minAmount: null,
      maxAmount: null,
      dateFrom: '',
      dateTo: '',
    }
  }

  const effectiveStart = computed(() =>
    hasCustomDateRange.value ? dateFromKey(filters.value.dateFrom).getTime() : period.start,
  )
  const effectiveEnd = computed(() =>
    hasCustomDateRange.value
      ? endOfDay(dateFromKey(filters.value.dateTo).getTime())
      : period.end,
  )

  const periodTransactions = computed(() => {
    let list = transactions.forPeriod(effectiveStart.value, effectiveEnd.value)
    if (filterCategoryId.value) {
      list = list.filter(
        (t) =>
          t.categoryId === filterCategoryId.value || t.subcategoryId === filterCategoryId.value,
      )
    }
    if (filterAccountId.value) {
      list = list.filter(
        (t) => t.accountId === filterAccountId.value || t.toAccountId === filterAccountId.value,
      )
    }
    if (filterTagId.value) {
      list = list.filter((t) => t.tagIds?.includes(filterTagId.value!))
    }
    if (filters.value.accountIds.length) {
      list = list.filter(
        (t) =>
          filters.value.accountIds.includes(t.accountId) ||
          (t.toAccountId && filters.value.accountIds.includes(t.toAccountId)),
      )
    }
    if (filters.value.types.length) {
      list = list.filter((t) => filters.value.types.includes(t.type))
    }
    if (filters.value.categoryIds.length) {
      // A selected top-level category matches every transaction under it
      // (including subcategories) since `t.categoryId` always holds the
      // top-level id; a selected subcategory narrows to just that one.
      list = list.filter(
        (t) =>
          (t.categoryId && filters.value.categoryIds.includes(t.categoryId)) ||
          (t.subcategoryId && filters.value.categoryIds.includes(t.subcategoryId)),
      )
    }
    if (filters.value.tagIds.length) {
      list = list.filter((t) => t.tagIds?.some((id) => filters.value.tagIds.includes(id)))
    }
    if (filters.value.minAmount != null) {
      list = list.filter(
        (t) => Math.abs(baseCurrency.toBase(t.amount, t.currency, t.date)) >= filters.value.minAmount!,
      )
    }
    if (filters.value.maxAmount != null) {
      list = list.filter(
        (t) => Math.abs(baseCurrency.toBase(t.amount, t.currency, t.date)) <= filters.value.maxAmount!,
      )
    }
    return list
  })

  // A transaction's signed amount, in the CURRENTLY SHOWN currency
  // ("Показувати суми в…"). On a cross-profile transfer this is negative
  // (expense-shaped) from the SENDER's perspective — see TransactionFormModal's
  // `submit()` — which is correct for the sender, but for the recipient
  // viewing the very same synced doc it silently subtracts money they
  // received. `nativeSignedAmount` already flips the sign to match whoever's
  // being viewed, the same way OverviewDataView does it: an expense if they
  // sent it, income if they received it. In "all" mode there's no single
  // perspective — the transfer is just money moving between two family
  // members, so it nets to 0 there.
  //
  // The base-currency figure itself prefers an EXACT recorded amount over a
  // rate conversion whenever the shown currency matches either side
  // actually on the transaction (see signedAmountInCurrency/otherCurrencyAmount)
  // — e.g. groceries entered as exactly 300₴ off a USD card: switching
  // "Показувати суми в…" to ₴ shows exactly 300, not whatever $7.50 converts to
  // at some rate. Falls back to converting at the operation's own day rate
  // only when the shown currency matches neither the account's nor the
  // category's/destination's.
  function signedNet(t: Transaction): number {
    const signed = nativeSignedAmount(t, viewAs.effectiveUid)
    return signedAmountInCurrency(
      signed,
      t.currency,
      baseCurrency.code,
      otherCurrencyAmount(t),
      baseCurrency.toBase,
      t.date,
    )
  }

  /** One entry in a day-group's row list: either a plain operation, or every operation sharing one receiptId collapsed into a single card (see ReceiptGroupCard.vue) — even a solo (1-item) chek, so it always has a place to reach ReceiptEditModal.vue from. */
  type DayRow =
    | { kind: 'tx'; tx: Transaction }
    | { kind: 'receipt'; receiptId: string; items: Transaction[] }

  function groupByReceipt(list: Transaction[]): DayRow[] {
    const grouped = new Set<string>()
    const rows: DayRow[] = []
    for (const t of list) {
      if (t.receiptId) {
        if (grouped.has(t.receiptId)) continue
        grouped.add(t.receiptId)
        const items = list.filter((x) => x.receiptId === t.receiptId)
        rows.push({ kind: 'receipt', receiptId: t.receiptId, items })
        continue
      }
      rows.push({ kind: 'tx', tx: t })
    }
    return rows
  }

  const groups = computed(() => {
    const byDay = new Map<string, Transaction[]>()
    for (const t of periodTransactions.value) {
      const key = new Date(t.date).toDateString()
      if (!byDay.has(key)) byDay.set(key, [])
      byDay.get(key)!.push(t)
    }
    return [...byDay.entries()]
      .map(([, list]) => {
        // Every operation on the same calendar day shares the same `date`
        // (day-precision only, see Transaction.date) so it can't order them —
        // newest created/edited goes first within the day instead.
        const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt)
        return {
          date: new Date(list[0].date),
          rows: groupByReceipt(sorted),
          net: list.reduce((s, t) => s + signedNet(t), 0),
        }
      })
      .sort((a, b) => b.date.getTime() - a.date.getTime())
  })

  // Days rendered at a time. "All time" over years of history means
  // thousands of rows (icons, tags, receipt groups), enough to make a phone
  // stall on every change; the rest come a page at a time from "Показати ще".
  // Back to the first page whenever the period or a filter changes, not when
  // an operation is edited, so editing deep in the list doesn't collapse it.
  const DAYS_PER_PAGE = 60
  const shownDays = ref(DAYS_PER_PAGE)
  watch([effectiveStart, effectiveEnd, filterCategoryId, filterAccountId, filterTagId, () => JSON.stringify(filters.value)], () => {
    shownDays.value = DAYS_PER_PAGE
  })
  const visibleGroups = computed(() => groups.value.slice(0, shownDays.value))
  const hiddenDays = computed(() => groups.value.length - visibleGroups.value.length)

  function formatNet(net: number): string {
    // `net` is already base-currency (see signedNet) — day-total at the
    // CURRENT base-currency rate, per spec (no historical snapshot involved).
    return formatMoney(Math.abs(net), baseCurrency.code)
  }

  const initialBalance = ref<number | null>(null)
  const finalBalance = ref<number | null>(null)
  // Some account counted without a rate for its currency (see totalBalanceInBase).
  const balancesApproximate = ref(false)
  const balanceGuard = useLatestRun()
  watchEffect(async () => {
    const run = balanceGuard.start()
    const [initial, final] = await Promise.all([
      accounts.totalBalanceInBase(baseCurrency.code, effectiveStart.value - 1),
      accounts.totalBalanceInBase(baseCurrency.code, effectiveEnd.value),
    ])
    if (!balanceGuard.isCurrent(run)) return // a newer recompute started meanwhile — discard
    initialBalance.value = initial.total
    finalBalance.value = final.total
    balancesApproximate.value = initial.approximate || final.approximate
  })

  function rowMeta(tx: Transaction) {
    if (tx.type === 'transfer') {
      // Laid out like an expense/income row (see utils/transferRow.ts): the
      // counterparty account as icon + title, our own side in the sub-line,
      // the sender as the corner badge in "all" mode. Another member is shown
      // by their avatar in front of their account's name, not by name.
      const parts = transferRowParts(tx, viewAs.effectiveUid, allAccounts.byId, profiles.byId)
      const titleAccount = parts.title.account
      return {
        icon: titleAccount?.icon ?? TRANSFER_CATEGORY_ICON,
        color: titleAccount?.color ?? TRANSFER_CATEGORY_COLOR,
        square: true,
        title: titleAccount?.name ?? '?',
        titlePerson: parts.title.person,
        subPrefix: t(parts.subRole === 'from' ? 'transactions.form.fromAccount' : 'transactions.form.toAccount'),
        subtitle: parts.sub.account?.name ?? '?',
        subPerson: parts.sub.person,
        amountClass: 'transfer',
        owner: parts.sender,
      }
    }
    const category = categories.byId(tx.categoryId)
    const sub = categories.byId(tx.subcategoryId ?? undefined)
    const account = allAccounts.byId(tx.accountId)
    const title = category ? (sub ? `${category.name} (${sub.name})` : category.name) : '—'
    return {
      icon: sub?.icon ?? category?.icon ?? 'mdiHelpCircleOutline',
      color: sub?.color ?? category?.color ?? '#9a9a9e',
      square: false,
      title,
      titlePerson: null as Profile | null,
      subPrefix: '',
      subtitle: account?.name ?? '',
      subPerson: null as Profile | null,
      amountClass: tx.type === 'expense' ? 'expense' : 'income',
      // "All" mode mixes every family member's operations in one list — badge
      // whose it is. Outside that mode there's only ever one owner in view, so
      // it would be redundant.
      owner: viewAs.mode === 'all' ? (profiles.byId(account?.ownerId) ?? null) : null,
    }
  }

  function rowSign(t: Transaction): string {
    return t.type === 'expense' ? '-' : t.type === 'income' ? '+' : ''
  }

  /** This operation's tags, resolved to their current name/color — silently drops a dangling id (a tag deleted since, see stores/tags.ts's remove()) rather than rendering an empty/broken chip for it. */
  function visibleTags(tx: Transaction) {
    return (tx.tagIds ?? []).map((id) => tagsStore.byId(id)).filter((tg): tg is NonNullable<typeof tg> => !!tg)
  }

  /**
   * The OTHER side of a two-currency operation — a cross-currency transfer
   * (destination account's currency differs from the source's), or an
   * expense/income against a category whose own currency differs from the
   * account's (see TransactionFormModal.vue's isCrossCurrencyTransfer /
   * isCrossCurrencyCategory, which is what actually collects `toAmount` in the
   * first place). `null` when the currencies match — a single amount is shown then.
   */
  interface RowAmount {
    amount: number
    currency: string
    // The account's/category's own Settings → "Формат валюти" override, if
    // any (see Account.currencyDisplay/Category.currencyDisplay) — whichever
    // of the two actually owns `currency` here, mirroring how AccountCard.vue/
    // CategoryTile.vue already show that same account's/category's amounts.
    currencyDisplay?: CurrencyDisplayStyle | null
  }

  function otherCurrencyAmount(t: Transaction): RowAmount | null {
    // Requires an actual recorded `toAmount` — never fabricated by reusing the
    // primary amount under a different currency's label, which would silently
    // imply a false 1:1 parity. Missing on old transactions saved before a
    // category picked up a currency (or before this feature existed at all).
    if (t.toAmount == null) return null
    if (t.type === 'transfer') {
      const dest = allAccounts.byId(t.toAccountId)
      if (!dest || dest.currency === t.currency) return null
      return { amount: t.toAmount, currency: dest.currency, currencyDisplay: dest.currencyDisplay }
    }
    // In the currency it was recorded in, which needn't be the category's
    // current one — see Transaction.toCurrency. The category's own display
    // override only applies while it's still that category's currency.
    const category = categories.byId(t.categoryId)
    const categoryCurrency = resolveCategoryCurrency(category, settings.baseCurrency, transactions.all)
    const currency = toAmountCurrency(t, () => categoryCurrency)
    if (!currency || currency === t.currency) return null
    return {
      amount: t.toAmount,
      currency,
      currencyDisplay: currency === categoryCurrency ? category?.currencyDisplay : undefined,
    }
  }

  /** The source account's own amount/currency/display — what `primaryAmount`/`secondaryAmount` fall back to below. */
  function accountAmount(t: Transaction): RowAmount {
    return { amount: t.amount, currency: t.currency, currencyDisplay: allAccounts.byId(t.accountId)?.currencyDisplay }
  }

  /**
   * Which figure leads a two-currency row: for expense/income, the category's
   * own currency is what actually got spent/earned in real terms (e.g.
   * groceries priced at 300₴ that happened to debit $7.50 off a USD card) —
   * that's the natural PRIMARY number, with the account-currency debit/credit
   * demoted to the secondary one below it. A transfer has no such "real
   * amount" to prefer, so the source account's own amount stays primary there.
   */
  function primaryAmount(t: Transaction): RowAmount {
    const other = otherCurrencyAmount(t)
    return other && t.type !== 'transfer' ? other : accountAmount(t)
  }
  function secondaryAmount(t: Transaction): RowAmount | null {
    const other = otherCurrencyAmount(t)
    if (!other) return null
    return t.type !== 'transfer' ? accountAmount(t) : other
  }

  /** Pre-formatted (signed, with its own currency symbol) label for `primaryAmount`. */
  function primaryAmountLabel(t: Transaction): string {
    const p = primaryAmount(t)
    return `${rowSign(t)}${formatMoney(p.amount, p.currency, { currencyDisplay: p.currencyDisplay })}`
  }
  /** Pre-formatted (signed, with its own currency symbol) label for `secondaryAmount`, or null when there isn't one. */
  function secondaryAmountLabel(t: Transaction): string | null {
    const s = secondaryAmount(t)
    if (!s) return null
    return `${rowSign(t)}${formatMoney(s.amount, s.currency, { currencyDisplay: s.currencyDisplay })}`
  }

  function openCreate() {
    popups.openTransactionForm({
      presetCategoryId: filterCategoryId.value ?? undefined,
    })
  }
  function openEdit(t: Transaction) {
    popups.openTransactionForm({ transaction: t })
  }

  // ---------- Меню довгого тапу на операції ----------
  // A long press (right-click with a mouse) opens the row's actions. Not a
  // sideways swipe on the row: that gesture already pages the period (see
  // PeriodPageView.vue). Not while viewing another profile (read-only) or
  // picking operations for a receipt: the handlers aren't bound then.
  const transactionActions = useTransactionActions()
  const menuTx = ref<Transaction | null>(null)
  const longPress = useLongPress<Transaction>((tx) => {
    menuTx.value = tx
  })
  const menuEnabled = computed(() => !readOnly.value && !selectMode.value)

  function onRowPointerdown(e: PointerEvent, tx: Transaction) {
    if (menuEnabled.value) longPress.onPointerdown(e, tx)
  }
  function onRowContextmenu(e: MouseEvent, tx: Transaction) {
    if (menuEnabled.value) longPress.onContextmenu(e, tx)
  }
  function onRowClick(tx: Transaction) {
    if (longPress.consumeClick()) return // the click that ends a long press
    if (selectMode.value) toggleSelect(tx)
    else if (!readOnly.value) openEdit(tx)
  }

  const menuTitle = computed(() => (menuTx.value ? `${rowMeta(menuTx.value).title} · ${primaryAmountLabel(menuTx.value)}` : ''))

  const menuOptions = computed<ListOption[]>(() => {
    const tx = menuTx.value
    if (!tx) return []
    // Someone else's operation (a transfer they made to this profile): the form
    // only shows it, so there's nothing to copy or regroup — the same choice
    // as TransactionFormModal.vue's read-only foreign view.
    const own = tx.ownerId === authStore.uid
    // Icons match the form's footer buttons and the list's own select button.
    const options: ListOption[] = [{ value: 'edit', label: t('common.edit'), icon: 'mdiPencilOutline' }]
    if (own) {
      options.push({ value: 'duplicate', label: t('transactions.form.duplicate'), icon: 'mdiContentDuplicate' })
      if (tx.receiptId) options.push({ value: 'receipt', label: t('receipts.editTitle'), icon: 'mdiReceiptTextOutline' })
      else if (tx.type !== 'transfer') options.push({ value: 'receipt', label: t('transactions.form.addToReceipt'), icon: 'mdiReceiptTextPlusOutline' })
      else if (exchangeShape([tx])) options.push({ value: 'exchange', label: t('exchange.several'), icon: TRANSFER_CATEGORY_ICON })
      if (isMergeable(tx)) options.push({ value: 'select', label: t('transactions.ops.mergeOperations'), icon: 'mdiCheckboxMultipleMarkedOutline' })
    }
    options.push({ value: 'delete', label: t('common.delete'), icon: 'mdiTrashCanOutline', danger: true })
    return options
  })

  // The menu closes first and the action runs a tick later: a popup closing and
  // another opening in the same flush can crash Vue's patcher (see App.vue).
  async function onMenuSelect(value: string) {
    const tx = menuTx.value
    menuTx.value = null
    if (!tx) return
    await nextTick()
    switch (value) {
      case 'edit':
        transactionActions.edit(tx)
        break
      case 'duplicate':
        transactionActions.duplicate(tx)
        break
      case 'receipt':
        transactionActions.addToReceipt(tx)
        break
      case 'exchange':
        transactionActions.addToExchange(tx)
        break
      case 'select':
        selectMode.value = true
        selectedIds.value = new Set([tx.id])
        break
      case 'delete':
        transactionActions.remove(tx)
        break
    }
  }

  // ---------- Щойно збережена операція ----------
  // After the form saves (see popups.markSaved), the list scrolls to the
  // operation and flashes its row (its receipt's card, for one in a receipt).
  // Dated outside the list shown, a toast offers to go to its period instead.
  const toasts = useToastsStore()
  const flashKey = ref<string | null>(null)
  // The liveQuery brings the saved row in a moment after the write.
  const ROW_WAIT_MS = 1000
  let flashTimer: ReturnType<typeof setTimeout> | null = null

  /** Resolves true once `ready()` holds, checked on every change to the operations, or false after ROW_WAIT_MS. */
  function waitForTransactions(ready: () => boolean): Promise<boolean> {
    if (ready()) return Promise.resolve(true)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        stop()
        resolve(false)
      }, ROW_WAIT_MS)
      const stop = watch(
        () => transactions.all,
        () => {
          if (!ready()) return
          clearTimeout(timer)
          stop()
          resolve(true)
        },
      )
    })
  }

  function endFlash() {
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = null
    flashKey.value = null
  }
  function onFlashEnd(e: AnimationEvent) {
    if (e.animationName.startsWith('row-flash')) endFlash()
  }

  /** `block`: where the row lands — 'nearest' (just into view) after a save, 'center' for one found by search, likely far from where the list was. */
  async function flashRow(key: string, block: ScrollLogicalPosition = 'nearest') {
    endFlash()
    await nextTick() // the class goes off and on again, so a second save flashes again
    flashKey.value = key
    // In case animationend never comes (the row left the list mid-flash).
    flashTimer = setTimeout(endFlash, DUR_EMPHASIS_MS * 2 + DUR_BASE_MS)
    await nextTick()
    const el = document.querySelector(`[data-tx-id="${CSS.escape(key)}"], [data-receipt-id="${CSS.escape(key)}"]`)
    el?.scrollIntoView({ block, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  // Sync, so the "saved on" toast is up before the form's own (an over-budget
  // warning, see TransactionFormModal.vue's submit) and that one wins.
  watch(
    () => popups.lastSaved,
    async (saved) => {
      if (!saved) return
      if (saved.date < effectiveStart.value || saved.date > effectiveEnd.value) {
        // A custom date range stays put: going to the operation's period wouldn't show it.
        const direction = hasCustomDateRange.value ? null : period.directionTo(saved.date)
        toasts.show({
          text: t('transactions.savedOn', { date: dayMonthLong(saved.date) }),
          ...(direction
            ? {
                actionLabel: t('common.goTo'),
                onAction: () => requestPeriodTransition(direction, () => period.goToDate(saved.date)),
              }
            : {}),
        })
        return
      }
      const arrived = await waitForTransactions(() => transactions.all.some((tx) => tx.id === saved.id && tx.date === saved.date))
      if (!arrived || popups.lastSaved !== saved) return
      const tx = transactions.all.find((x) => x.id === saved.id)
      if (tx) await flashRow(tx.receiptId ?? tx.id)
    },
    { flush: 'sync' },
  )
  onBeforeUnmount(endFlash)

  // ---------- Операція з пошуку ----------
  // A search result tapped (see SearchModal.vue): the period moves to the
  // operation's date, the filters are reset if they hide it, the list grows
  // to reach its day, and its row (its receipt's card) scrolls to the middle
  // and flashes. A read-only view (another profile's) does this too.
  async function revealTransaction(id: string) {
    const tx = transactions.all.find((x) => x.id === id)
    if (!tx) return
    if (!hasCustomDateRange.value && period.directionTo(tx.date)) period.goToDate(tx.date)
    await nextTick()
    if (!periodTransactions.value.some((x) => x.id === id)) {
      // A filter hides it, or a custom date range leaves it out: they all go.
      clearAllFilters()
      if (filterCategoryId.value || filterAccountId.value || filterTagId.value) await router.replace({ path: '/operations' })
      if (period.directionTo(tx.date)) period.goToDate(tx.date)
      await nextTick()
    }
    // After the nextTicks above, so the shownDays reset that a change of
    // period or filters brings (a watcher) has already run.
    const day = new Date(tx.date).toDateString()
    const index = groups.value.findIndex((g) => g.date.toDateString() === day)
    if (index < 0) return
    if (index >= shownDays.value) shownDays.value = (Math.floor(index / DAYS_PER_PAGE) + 1) * DAYS_PER_PAGE
    await flashRow(tx.receiptId ?? tx.id, 'center')
  }
  // Immediate: a search opened on another page asks before this page mounts.
  watch(
    () => popups.revealRequest,
    (request) => {
      if (request && popups.takeRevealRequest()) void revealTransaction(request.id)
    },
    { immediate: true },
  )

  // ---------- Чек: редагування метаданих ----------
  // Від'єднання операції від чека тепер живе лише в TransactionFormModal.vue's
  // footer ("Відв'язати", замінює "Додати в чек" для вже згрупованої операції)
  // — єдина точка входу, замість окремих швидких іконок тут і на ReceiptGroupCard.

  // Через popups store (не локальний ref) — той самий примірник, який
  // TransactionFormModal's "Додати в чек" відкриває з App.vue, щоб обидва шляхи
  // (клік по картці чека тут, чи кнопка в формі операції з будь-якої сторінки)
  // вели в один Modal. Обмін відкриває свій (ExchangeModal.vue).
  function openReceiptEdit(id: string) {
    transactionActions.openGroup(id)
  }

  // ---------- Обмін ----------
  // The groups that are an exchange, not a receipt (see utils/exchange.ts),
  // each with all of its transfers — the whole scoped list, not just what
  // the filters leave on screen.
  const exchanges = computed(() => {
    const byGroup = new Map<string, Transaction[]>()
    const receiptIds = new Set<string>()
    for (const tx of transactions.all) {
      if (!tx.receiptId || receiptIds.has(tx.receiptId)) continue
      if (tx.type !== 'transfer') {
        receiptIds.add(tx.receiptId)
        byGroup.delete(tx.receiptId)
        continue
      }
      const list = byGroup.get(tx.receiptId)
      if (list) list.push(tx)
      else byGroup.set(tx.receiptId, [tx])
    }
    const result = new Map<string, { shape: ExchangeShape; list: Transaction[] }>()
    for (const [id, list] of byGroup) {
      const shape = exchangeOf(allReceipts.byId(id), list)
      if (shape) result.set(id, { shape, list })
    }
    return result
  })

  /** What an exchange's card shows: its single amount, and how the deal compares with the day's rate. */
  function exchangeCard(receiptId: string): { amountLabel: string; gainLabel: string | null } | null {
    const exchange = exchanges.value.get(receiptId)
    if (!exchange) return null
    const { shape, list } = exchange
    const account = allAccounts.byId(shape.sharedId)
    if (!account) return null
    const legs = list.map((tx) => exchangeLeg(tx, shape.direction))
    const single: Money = { amount: roundMoney(legs.reduce((sum, leg) => sum + leg.share, 0), account.currency), currency: account.currency }
    const several = legs.map((leg) => ({ amount: leg.amount, currency: allAccounts.byId(leg.accountId)?.currency ?? account.currency }))
    const [given, received] = shape.direction === 'in' ? [several, [single]] : [[single], several]
    const gain = exchangeGain(given, received, account.currency, (from, to) => baseCurrency.rateOn(from, to, list[0].date))
    return {
      amountLabel: formatMoney(single.amount, single.currency, { currencyDisplay: account.currencyDisplay }),
      gainLabel: gain == null ? null : t('receipts.rateMarkup', { percent: formatPercentDelta(gain) }),
    }
  }

  /** The account a group's card names: the receipt's, or the one an exchange's amounts all go into ("→ Готівка €") or come out of. */
  function groupAccountName(receiptId: string): string | null {
    const shape = exchanges.value.get(receiptId)?.shape
    const name = allAccounts.byId(shape?.sharedId ?? allReceipts.byId(receiptId)?.accountId)?.name ?? null
    if (!shape || !name) return name
    return shape.direction === 'in' ? `→ ${name}` : `${name} →`
  }

  // Inside an exchange's card a row is the leg's own account and amount, with
  // its share of the single amount under it: the shared account is in the header.
  function groupRowMeta(tx: Transaction) {
    const meta = rowMeta(tx)
    const shape = tx.receiptId ? exchanges.value.get(tx.receiptId)?.shape : undefined
    if (!shape) return meta
    const account = allAccounts.byId(exchangeLeg(tx, shape.direction).accountId)
    return { ...meta, icon: account?.icon ?? TRANSFER_CATEGORY_ICON, color: account?.color ?? TRANSFER_CATEGORY_COLOR, square: !!account, title: account?.name ?? '?' }
  }
  const legSecond = (tx: Transaction) => !!tx.receiptId && exchanges.value.get(tx.receiptId)?.shape.direction === 'out' && !!secondaryAmountLabel(tx)
  const groupPrimaryLabel = (tx: Transaction) => (legSecond(tx) ? secondaryAmountLabel(tx)! : primaryAmountLabel(tx))
  const groupSecondaryLabel = (tx: Transaction) => (legSecond(tx) ? primaryAmountLabel(tx) : secondaryAmountLabel(tx))

  // ---------- Чек: чого бракує до його суми ----------
  // Never stored — counted from every operation of the receipt (the whole
  // scoped list, not just what the filters leave on screen), and only for a
  // receipt with a TOTAL to count against (see utils/receiptSplit.ts's
  // receiptShortfall). Less than half a minor unit either way is nothing.
  const receiptShortfalls = computed(() => {
    const result = new Map<string, { account: number; receipt: number | null; accountCurrency: string; receiptCurrency: string }>()
    const withTotal = new Map(allReceipts.all.filter((r) => r.total != null).map((r) => [r.id, r]))
    if (!withTotal.size) return result
    const parts = new Map<string, Transaction[]>()
    for (const t of transactions.all) {
      if (!t.receiptId || !withTotal.has(t.receiptId)) continue
      const list = parts.get(t.receiptId)
      if (list) list.push(t)
      else parts.set(t.receiptId, [t])
    }
    for (const [id, list] of parts) {
      const receipt = withTotal.get(id)!
      const accountCurrency = allAccounts.byId(receipt.accountId ?? undefined)?.currency ?? list[0].currency
      const shortfall = receiptShortfall(receipt, accountCurrency, list)
      if (!shortfall || Math.abs(shortfall.account) < 10 ** -currencyFractionDigits(accountCurrency) / 2) continue
      result.set(id, { ...shortfall, accountCurrency, receiptCurrency: receipt.currency || accountCurrency })
    }
    return result
  })

  /** "Не розподілено: 25,26 lei ≈ 233,95 ₴" on a receipt card, or what its operations go over by. */
  function receiptShortfallLabel(receiptId: string): string | null {
    const shortfall = receiptShortfalls.value.get(receiptId)
    if (!shortfall) return null
    const currencyDisplay = allAccounts.byId(allReceipts.byId(receiptId)?.accountId ?? undefined)?.currencyDisplay
    const accountSide = formatMoney(Math.abs(shortfall.account), shortfall.accountCurrency, { currencyDisplay })
    if (shortfall.account < 0) return t('receipts.overAllocated', { amount: accountSide })
    const amount =
      shortfall.receiptCurrency !== shortfall.accountCurrency && shortfall.receipt != null && shortfall.receipt > 0
        ? `${formatMoney(shortfall.receipt, shortfall.receiptCurrency)} ≈ ${accountSide}`
        : accountSide
    return t('receipts.unallocated', { amount })
  }

  // "Додати операцію": a new operation in that receipt for what's missing —
  // in the account's currency and, for a receipt in another one, its line in
  // the receipt's; the names of the lines left out of it as the note.
  function addMissingToReceipt(receiptId: string) {
    const receipt = allReceipts.byId(receiptId)
    const shortfall = receiptShortfalls.value.get(receiptId)
    if (!receipt || !shortfall || shortfall.account <= 0) return
    const foreign = shortfall.receiptCurrency !== shortfall.accountCurrency
    popups.openTransactionForm({
      presetType: 'expense',
      presetAccountId: receipt.accountId ?? undefined,
      presetDate: receipt.date ?? undefined,
      presetAmount: shortfall.account,
      presetToAmount: foreign && shortfall.receipt != null && shortfall.receipt > 0 ? shortfall.receipt : undefined,
      presetToCurrency: foreign ? shortfall.receiptCurrency : undefined,
      presetNote: receipt.note ?? undefined,
      presetReceiptId: receiptId,
    })
  }

  // ---------- Чек: об'єднання наявних операцій ----------

  // Витрата чи дохід, а також переказ — у чеку це частина оплати: решта чи
  // доплата з іншого рахунку (див. utils/receiptMerge.ts's mergeBlocker). Операція без receiptId — звична "не в чеку". Операція з receiptId теж
  // придатна до об'єднання, ЯКЩО цей чек зараз "самотній" (одна операція) —
  // такий чек рендериться просто як звичайний рядок (ReceiptGroupCard
  // показується лише від 2 операцій), тож єдиний спосіб додати до нього ще
  // операцій — саме через це об'єднання чи через ReceiptEditModal.vue,
  // відкритий з нього ж (кнопка "Додати в чек" у формі операції); вже
  // "справжній" (2+) чек має власний UI для розширення (клік по картці ->
  // "Додати операцію в чек" у ReceiptEditModal), тут не пропонується.
  function isMergeable(t: Transaction): boolean {
    return isMergeableTx(transactions.all, t)
  }

  const selectMode = ref(false)
  const selectedIds = ref<Set<string>>(new Set())

  function toggleSelectMode() {
    selectMode.value = !selectMode.value
    selectedIds.value = new Set()
  }

  function toggleSelect(t: Transaction) {
    if (!isMergeable(t)) return
    const next = new Set(selectedIds.value)
    if (next.has(t.id)) next.delete(t.id)
    else next.add(t.id)
    selectedIds.value = next
  }

  const selectedTransactions = computed(() =>
    transactions.all.filter((t) => selectedIds.value.has(t.id)),
  )

  // Самі перекази — це обмін: усі на один рахунок чи всі з одного, за один
  // день (див. utils/exchange.ts). Інакше чек: хоч одна покупка, один рахунок, один календарний день (той
  // самий інваріант, що й скан чека застосовує уніфіковано до всіх драфтів —
  // див. ReceiptEditModal.vue), а кожен переказ — з цього рахунку чи на нього.
  const mergeProblem = computed(() => mergeBlocker(selectedTransactions.value))
  const canMerge = computed(() => mergeProblem.value === null)

  const mergeHint = computed(() => {
    switch (mergeProblem.value) {
      case 'tooFew':
        return t('transactions.ops.selectAtLeastTwo')
      case 'accountOrDay':
        return t('transactions.ops.mustShareAccountAndDay')
      case 'notExchange':
        return t('transactions.ops.exchangeRule')
      default:
        return t(mergeKind(selectedTransactions.value) === 'exchange' ? 'transactions.ops.mergeExchange' : 'transactions.ops.merge', {
          count: selectedIds.value.size,
        })
    }
  })

  const merging = ref(false)
  async function mergeSelected() {
    if (!canMerge.value || merging.value) return
    merging.value = true
    try {
      const sel = selectedTransactions.value
      // The receipt takes after a purchase, not after its change. An exchange
      // takes after the account all of its transfers share.
      const shape = mergeKind(sel) === 'exchange' ? exchangeShape(sel) : null
      const first = sel.find((t) => t.type !== 'transfer') ?? sel[0]
      const accountId = shape?.sharedId ?? first.accountId
      const fields = {
        date: first.date,
        currency: shape ? (allAccounts.byId(accountId)?.currency ?? first.currency) : first.currency,
        accountId,
      }
      // Reuse a solo receipt already in the selection (see isMergeable) instead
      // of always creating a fresh one — keeps whatever merchant name it had
      // rather than silently dropping it. If two DIFFERENT solo receipts end up
      // selected together, the first one wins and the other is left behind
      // empty (harmless — an unreferenced receipt is simply invisible, same as
      // one from a scanned-then-fully-detached photo).
      const reused = sel.find((t) => t.receiptId && t.type !== 'transfer') ?? sel.find((t) => t.receiptId)
      await atomically(async () => {
        const receiptId = reused?.receiptId ?? (await receiptsStore.add({ merchant: null, ...fields })).id
        // One taken over from a transfer was about that transfer: its account
        // and amounts aren't this group's.
        if (reused?.type === 'transfer') {
          const reset: Partial<Receipt> = { ...fields, total: null, chargedAmount: null, note: null }
          await receiptsStore.update(receiptId, reset)
        }
        for (const t of sel) {
          if (t.receiptId !== receiptId) await transactions.update(t.id, { receiptId })
        }
      })
      toggleSelectMode()
    } finally {
      merging.value = false
    }
  }

  // ---------- Скан чека ----------
  // "Фото чека" веде в той самий ReceiptEditModal, що й "Редагувати чек" (див.
  // popups.ts's receiptEdit) — лише з `scanFile` замість `receiptId`/
  // `seedTransaction`, щоб рахунок/дата/склад операцій виглядали й поводились
  // однаково незалежно від того, звідки чек узявся.

  // Scanning is POST /api/receipts/scan on whatever server is connected
  // (see backend/src/util/gemini.js) — meaningless in local mode (no
  // server at all) and hidden if the connected server never got a
  // GEMINI_API_KEY (see server.remoteConfig.features.receiptScanning,
  // fetched from GET /api/config/public).
  const canScanReceipts = computed(() => server.mode === 'remote' && server.remoteConfig?.features.receiptScanning === true)

  const showReceiptCapture = ref(false)

  function openReceiptCapture() {
    showReceiptCapture.value = true
  }
  // `picked` fires from inside a native `paste` event on ReceiptCaptureModal's
  // own contenteditable paste target — closing it and opening ReceiptEditModal
  // in the very same synchronous tick coalesces both Teleport/Transition
  // updates into one Vue flush and can crash the patcher (observed as "Cannot
  // read properties of null (reading 'emitsOptions')"). Awaiting nextTick lets
  // the capture modal's close fully flush first.
  async function onReceiptPicked(file: File) {
    showReceiptCapture.value = false
    await nextTick()
    popups.openReceiptEdit({ scanFile: file })
  }

  // ---------- Ярлики застосунку ----------
  // `/operations?action=expense|income|scan`, from a long press on the
  // installed app's icon (the manifest's shortcuts, see vite.config.ts). The
  // query goes first, so reloading the page doesn't open the form again, and
  // so the popup's own history entry (see utils/modalHistory.ts) comes after
  // the replaced one instead of being replaced itself.
  onMounted(async () => {
    const action = parseLaunchAction(route.query.action)
    if (!action) return
    await router.replace({ query: {} })
    if (readOnly.value) return
    if (action === 'scan') {
      if (canScanReceipts.value) openReceiptCapture()
      return
    }
    popups.openTransactionForm({ presetType: action })
  })
</script>

<template>
  <RecurringDueBanner />

  <div class="filter-row">
    <div
      v-if="filterCategory"
      class="filter-chip"
    >
      <IconCircle
        :icon="filterCategory.icon"
        :color="filterCategory.color"
        :size="24"
      />
      <span>{{ t('transactions.ops.filterChip', { name: filterCategory.name }) }}</span>
      <button
        class="clear-filter"
        :aria-label="t('transactions.ops.removeFilterAria')"
        @click="clearCategoryFilter"
      >
        ✕
      </button>
    </div>
    <div
      v-if="filterAccount"
      class="filter-chip"
    >
      <IconCircle
        :icon="filterAccount.icon"
        :color="filterAccount.color"
        :size="24"
        square
      />
      <span>{{ t('transactions.ops.accountChip', { name: filterAccount.name }) }}</span>
      <button
        class="clear-filter"
        :aria-label="t('transactions.ops.removeFilterAria')"
        @click="clearAccountFilter"
      >
        ✕
      </button>
    </div>
    <div
      v-if="filterTag"
      class="filter-chip"
    >
      <IconCircle
        icon="mdiTagOutline"
        :color="filterTag.color"
        :size="24"
      />
      <span>{{ t('transactions.ops.tagChip', { name: filterTag.name }) }}</span>
      <button
        class="clear-filter"
        :aria-label="t('transactions.ops.removeFilterAria')"
        @click="clearTagFilter"
      >
        ✕
      </button>
    </div>
    <div
      v-if="hasActiveFilters"
      class="filter-chip"
    >
      <MdiIcon
        name="mdiFilterVariant"
        :size="16"
        color="var(--accent)"
      />
      <span>{{ t('transactions.ops.filterCountChip', { count: activeFilterCount }) }}</span>
      <button
        class="clear-filter"
        :aria-label="t('transactions.ops.resetFiltersAria')"
        @click="clearAllFilters"
      >
        ✕
      </button>
    </div>
    <button
      class="filter-btn"
      @click="showFilterModal = true"
    >
      <MdiIcon
        name="mdiTune"
        :size="18"
      />
      <span>{{ t('transactions.ops.filters') }}</span>
    </button>
    <button
      v-if="!readOnly"
      class="filter-btn"
      @click="toggleSelectMode"
    >
      <MdiIcon
        :name="selectMode ? 'mdiClose' : 'mdiCheckboxMultipleMarkedOutline'"
        :size="18"
      />
      <span>{{ selectMode ? t('common.cancel') : t('transactions.ops.mergeOperations') }}</span>
    </button>
  </div>

  <div class="balance-bar">
    <div class="cell">
      <span class="label">{{ t('transactions.ops.initialBalance') }}</span>
      <span class="value income" :title="balancesApproximate ? t('common.approximateTotalHint') : undefined">{{
        initialBalance === null ? '…' : formatMoneyApprox(initialBalance, baseCurrency.code, balancesApproximate)
      }}</span>
    </div>
    <div class="cell">
      <span class="label">{{ t('transactions.ops.finalBalance') }}</span>
      <span
        class="value"
        :class="{ negative: (finalBalance ?? 0) < 0 }"
        :title="balancesApproximate ? t('common.approximateTotalHint') : undefined"
      >
        {{ finalBalance === null ? '…' : formatMoneyApprox(finalBalance, baseCurrency.code, balancesApproximate) }}
      </span>
    </div>
  </div>

  <div
    v-if="!groups.length"
    class="empty-state"
  >
    <p class="empty">
      {{
        filterCategory
          ? t('transactions.ops.emptyForCategory')
          : filterAccount
            ? t('transactions.ops.emptyForAccount')
            : filterTag
              ? t('transactions.ops.emptyForTag')
              : t('transactions.ops.emptyForPeriod')
      }}
    </p>
  </div>

  <div
    v-for="group in visibleGroups"
    :key="group.date.toDateString()"
    class="day-group"
  >
    <div class="day-heading">
      <div class="day-num-col">
        <span class="day-num">{{ dayHeader(group.date).day }}</span>
      </div>
      <div class="day-label-col">
        <span class="weekday">{{ dayHeader(group.date).weekday }}</span>
        <span class="monthyear">{{ dayHeader(group.date).monthYear }}</span>
      </div>
      <span
        class="day-total"
        :class="{ negative: group.net < 0 }"
      >
        {{ formatNet(group.net) }}
      </span>
    </div>

    <TransitionGroup
      tag="div"
      name="tx-row"
      class="tx-list"
    >
      <template
        v-for="row in group.rows"
        :key="row.kind === 'tx' ? row.tx.id : row.receiptId"
      >
        <button
          v-if="row.kind === 'tx'"
          class="row"
          :class="{
            'row--static': readOnly,
            'row--select': selectMode,
            'row--unselectable': selectMode && !isMergeable(row.tx),
            'row--lifted': menuTx?.id === row.tx.id,
            'row--flash': flashKey === row.tx.id,
          }"
          :data-tx-id="row.tx.id"
          @animationend="onFlashEnd"
          @pointerdown="onRowPointerdown($event, row.tx)"
          @pointermove="longPress.onPointermove"
          @pointerup="longPress.onPointerup"
          @pointercancel="longPress.onPointerup"
          @contextmenu="onRowContextmenu($event, row.tx)"
          @click="onRowClick(row.tx)"
        >
          <span
            v-if="selectMode"
            class="select-check"
          >
            <MdiIcon
              :name="selectedIds.has(row.tx.id) ? 'mdiCheckCircle' : 'mdiCircleOutline'"
              :size="20"
              :color="selectedIds.has(row.tx.id) ? 'var(--accent)' : 'var(--text-muted)'"
            />
          </span>
          <div class="row-icon-wrap">
            <IconCircle
              :icon="rowMeta(row.tx).icon"
              :color="rowMeta(row.tx).color"
              :square="rowMeta(row.tx).square"
              :size="44"
            />
            <span
              v-if="rowMeta(row.tx).owner"
              class="owner-badge"
            >
              <OwnerAvatar
                :profile="rowMeta(row.tx).owner!"
                :size="18"
              />
            </span>
            <span
              v-if="transactions.isPending(row.tx.id)"
              class="pending-badge"
              :title="t('common.pendingSync')"
              :aria-label="t('common.pendingSync')"
            >
              <MdiIcon
                name="mdiClockOutline"
                :size="10"
              />
            </span>
          </div>
          <div class="row-text">
            <span class="row-title"
              ><OwnerAvatar
                v-if="rowMeta(row.tx).titlePerson"
                :profile="rowMeta(row.tx).titlePerson!"
                :size="18"
                inline
              />{{ rowMeta(row.tx).title }}</span
            >
            <span class="row-sub"
              ><template v-if="rowMeta(row.tx).subPrefix">{{ rowMeta(row.tx).subPrefix }}: </template
              ><OwnerAvatar
                v-if="rowMeta(row.tx).subPerson"
                :profile="rowMeta(row.tx).subPerson!"
                :size="16"
                inline
              />{{ rowMeta(row.tx).subtitle }}</span
            >
            <span
              v-if="row.tx.note"
              class="row-note"
              >{{ row.tx.note }}</span
            >
            <span v-if="visibleTags(row.tx).length" class="row-tags">
              <span
                v-for="tg in visibleTags(row.tx)"
                :key="tg.id"
                class="row-tag-chip"
                :style="{ background: tg.color }"
              >
                {{ tg.name }}
              </span>
            </span>
          </div>
          <span class="row-amount-col">
            <span
              class="row-amount"
              :class="rowMeta(row.tx).amountClass"
            >
              {{ primaryAmountLabel(row.tx) }}
            </span>
            <span
              v-if="secondaryAmountLabel(row.tx)"
              class="row-amount row-amount-secondary"
              :class="rowMeta(row.tx).amountClass"
            >
              {{ secondaryAmountLabel(row.tx) }}
            </span>
          </span>
        </button>

        <ReceiptGroupCard
          v-else
          :class="{ 'row--flash': flashKey === row.receiptId }"
          :data-receipt-id="row.receiptId"
          @animationend="onFlashEnd"
          :items="exchanges.has(row.receiptId) ? inEntryOrder(row.items) : row.items"
          :merchant="allReceipts.byId(row.receiptId)?.merchant ?? null"
          :account-name="groupAccountName(row.receiptId)"
          :exchange="exchangeCard(row.receiptId)"
          :owner="
            viewAs.mode === 'all'
              ? (profiles.byId(allReceipts.byId(row.receiptId)?.ownerId) ?? null)
              : null
          "
          :read-only="readOnly"
          :row-meta="groupRowMeta"
          :primary-amount-label="groupPrimaryLabel"
          :secondary-amount-label="groupSecondaryLabel"
          :is-pending="transactions.isPending"
          :format-net="formatNet"
          :net-of="signedNet"
          :shortfall-label="receiptShortfallLabel(row.receiptId)"
          :can-add-missing="(receiptShortfalls.get(row.receiptId)?.account ?? 0) > 0"
          :missing-names="allReceipts.byId(row.receiptId)?.note ?? null"
          @edit-item="openEdit"
          @edit-receipt="openReceiptEdit(row.receiptId)"
          @add-missing="addMissingToReceipt(row.receiptId)"
        />
      </template>
    </TransitionGroup>
  </div>

  <button
    v-if="hiddenDays > 0"
    type="button"
    class="btn btn-secondary btn-block show-more"
    @click="shownDays += DAYS_PER_PAGE"
  >
    {{ t('transactions.ops.showMoreDays', { total: hiddenDays }) }}
  </button>

  <!-- Reserves scroll room below the last row so the fixed-position
       .fab-row / .merge-bar never covers the last list items once
       scrolled to the bottom. -->
  <div
    v-if="!readOnly"
    class="fab-clearance"
    aria-hidden="true"
  ></div>

  <!-- Teleported to <body>: position:fixed only escapes the page-transition's
       transform (App.vue animates route roots with `transform`) if the fab
       isn't a descendant of the transformed element — otherwise that
       transform makes it fixed's containing block, and the fab briefly
       renders at the transformed box's edges before snapping to its real
       viewport-fixed spot once the transition ends. -->
  <Teleport to="body">
    <template v-if="selectMode">
      <div class="fab-row merge-bar">
        <span class="merge-count">{{ t('transactions.ops.selectedCount', { count: selectedIds.size }) }}</span>
        <button
          type="button"
          class="btn btn-primary merge-btn"
          :disabled="!canMerge || merging"
          @click="mergeSelected"
        >
          {{ mergeHint }}
        </button>
      </div>
    </template>
    <template v-else-if="!readOnly">
      <div class="fab-row">
        <button
          v-if="canScanReceipts"
          class="fab fab--secondary"
          :aria-label="t('transactions.ops.scanReceiptAria')"
          @click="openReceiptCapture"
        >
          <MdiIcon
            name="mdiCameraOutline"
            :size="22"
          />
        </button>
        <button
          class="fab"
          :aria-label="t('transactions.ops.addOperationAria')"
          @click="openCreate"
        >
          <MdiIcon
            name="mdiPlus"
            :size="26"
          />
        </button>
      </div>
    </template>
  </Teleport>

  <OperationsFilterModal
    :open="showFilterModal"
    v-model="filters"
    @close="showFilterModal = false"
  />

  <ReceiptCaptureModal
    :open="showReceiptCapture"
    @close="showReceiptCapture = false"
    @picked="onReceiptPicked"
  />

  <OptionListModal
    :open="menuTx !== null"
    :title="menuTitle"
    :options="menuOptions"
    selected=""
    @select="onMenuSelect"
    @close="menuTx = null"
  />
</template>

<style lang="scss" scoped>
  .filter-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .filter-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--surface);
    border-radius: var(--radius-pill);
    padding: 6px 8px 6px 6px;
    box-shadow: var(--shadow-sm);
    font-size: var(--fs-footnote);
    font-weight: 600;
    width: fit-content;
  }

  .filter-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--surface);
    border: none;
    border-radius: var(--radius-pill);
    padding: 8px 14px;
    box-shadow: var(--shadow-sm);
    font-size: var(--fs-footnote);
    font-weight: 600;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .clear-filter {
    border: none;
    background: var(--surface-2);
    color: var(--text-secondary);
    width: 22px;
    height: 22px;
    border-radius: 50%;
    cursor: pointer;
    font-size: var(--fs-caption-sm);
    line-height: 1;
  }

  .balance-bar {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    background: var(--surface);
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: var(--shadow-sm);
  }

  .balance-bar .cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 16px;
    text-align: center;
  }

  .balance-bar .cell:first-child {
    border-right: 1px solid var(--border);
  }

  .balance-bar .label {
    font-size: var(--fs-caption-sm);
    color: var(--text-muted);
  }

  .balance-bar .value {
    font-size: var(--fs-callout);
    font-weight: 700;
    color: var(--income);
  }

  .balance-bar .value.negative {
    color: var(--expense);
  }

  /* Rows (and receipt cards) 6px apart, as DESIGN.md has list rows. */
  .tx-list {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .day-heading {
    display: grid;
    grid-template-columns: 30px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 14px 4px 8px;
  }

  .day-num-col {
    text-align: center;
  }

  .day-num {
    font-size: var(--fs-headline);
    font-weight: 700;
    color: var(--text-secondary);
  }

  .day-label-col {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .weekday {
    font-size: var(--fs-caption-sm);
    color: var(--text-muted);
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .monthyear {
    font-size: var(--fs-caption-sm);
    color: var(--text-muted);
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .day-total {
    font-size: var(--fs-body);
    font-weight: 700;
    color: var(--income);
  }

  .day-total.negative {
    color: var(--expense);
  }

  .tx-row-move,
  .tx-row-enter-active,
  .tx-row-leave-active {
    @include transition((transform, opacity), var(--dur-base));
  }
  .tx-row-enter-from,
  .tx-row-leave-to {
    opacity: 0;
    transform: translateY(-8px);
  }
  .tx-row-leave-active {
    position: absolute;
    width: 100%;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    background: var(--surface);
    border: none;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-sm);
    padding: 10px 12px;
    cursor: pointer;
    text-align: left;
    color: inherit;
    // A long press opens the row's menu: no iOS selection callout over it.
    -webkit-touch-callout: none;
    user-select: none;
  }

  /* The row the long-press menu is open for lifts off the list. */
  .row--lifted {
    transform: scale(1.02);
    box-shadow: var(--shadow-md);
    transition: transform var(--dur-base) var(--ease-spring), box-shadow var(--dur-base) var(--ease-standard);
  }

  /* The operation just saved (see flashRow): an accent wash that fades out. */
  .row--flash:not(.tx-row-leave-active) {
    position: relative;
  }
  .row--flash::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: var(--radius-md); // the row's and the receipt card's own
    background: var(--accent-soft);
    pointer-events: none;
    animation: row-flash calc(var(--dur-emphasis) * 2) var(--ease-exit) forwards;
  }
  @keyframes row-flash {
    from {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }

  .row--static {
    cursor: default;
  }

  .row--select {
    cursor: pointer;
  }

  .row--unselectable {
    opacity: 0.4;
    pointer-events: none;
  }

  .select-check {
    flex-shrink: 0;
    display: flex;
  }

  /* Row content (.row-icon-wrap, .row-title, .row-amount, badges, tag chips…)
     is styled globally in styles/_content.scss — shared with SearchModal,
     ReceiptGroupCard and RecurringView. */

  .show-more {
    margin-top: 16px;
  }

  /* Reserves scroll room below the last row for the .fab-clearance div
   rendered right after the list — see the template comment there. Desktop
   (fine pointer) leaves it at 0: .fab-row/.merge-bar sit low enough there
   not to matter. It only grows for the mobile/touch layout, sized for
   .fab-row's own footprint (both fabs sit side by side now, one row tall). */
  .fab-clearance {
    height: 0;
  }

  @include laptop() {
    .fab-clearance {
      /* .fab-row's own bottom offset + its height (the taller, 56px fab) +
       a bit of breathing room, inflated for the iOS safe-area exactly like
       .fab-row/.merge-bar. */
      height: calc(60px + env(safe-area-inset-bottom, 0px));
    }
  }

  /* .fab-row / .fab / .fab--secondary are global (styles/_buttons.scss).
   .merge-bar reuses the .fab-row anchor, so the merge confirmation appears
   exactly where the fab buttons were instead of a full-width bar. */
  .merge-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--surface);
    border-radius: var(--radius-md);
    padding: 10px;
    box-shadow: var(--shadow-md);
    z-index: 15;
  }

  .merge-count {
    flex: 1;
    font-size: var(--fs-body);
    font-weight: 600;
    color: var(--text-secondary);
  }

  .merge-btn {
    flex-shrink: 0;
    /* No forced nowrap: canMerge=false swaps the label for a full sentence
     (see mergeHint) that needs to wrap inside this now content-sized bar. */
  }
</style>

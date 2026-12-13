<script setup lang="ts">
  import { computed, nextTick, ref, watch, watchEffect } from 'vue'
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
  import { useBaseCurrency } from '../composables/useBaseCurrency'
  import { useLatestRun } from '../composables/useLatestRun'
  import IconCircle from '../components/common/IconCircle.vue'
  import MdiIcon from '../components/common/MdiIcon.vue'
  import OwnerAvatar from '../components/common/OwnerAvatar.vue'
  import OperationsFilterModal, {
    type OperationsFilters,
  } from '../components/transactions/OperationsFilterModal.vue'
  import ReceiptCaptureModal from '../components/transactions/ReceiptCaptureModal.vue'
  import ReceiptGroupCard from '../components/transactions/ReceiptGroupCard.vue'
  import RecurringDueBanner from '../components/recurring/RecurringDueBanner.vue'
  import { useReceiptsStore } from '../stores/receipts'
  import { formatMoney, formatMoneyApprox, dateFromKey, endOfDay, dayHeader, type CurrencyDisplayStyle } from '../utils/format'
  import { resolveCategoryCurrency } from '../utils/currencies'
  import { nativeSignedAmount, signedAmountInCurrency, toAmountCurrency } from '../utils/transactionAmounts'
  import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON } from '../utils/transferAnalytics'
  import { transferRowParts } from '../utils/transferRow'
  import { isMergeable as isMergeableTx, mergeBlocker } from '../utils/receiptMerge'
  import { currencyFractionDigits, receiptShortfall } from '../utils/receiptSplit'
  import { t } from '../i18n'
  import type { Profile, Transaction } from '../types/models'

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

  // ---------- Чек: редагування метаданих ----------
  // Від'єднання операції від чека тепер живе лише в TransactionFormModal.vue's
  // footer ("Відв'язати", замінює "Додати в чек" для вже згрупованої операції)
  // — єдина точка входу, замість окремих швидких іконок тут і на ReceiptGroupCard.

  // Через popups store (не локальний ref) — той самий примірник, який
  // TransactionFormModal's "Додати в чек" відкриває з App.vue, щоб обидва шляхи
  // (клік по картці чека тут, чи кнопка в формі операції з будь-якої сторінки)
  // вели в один Modal.
  function openReceiptEdit(id: string) {
    popups.openReceiptEdit({ receiptId: id })
  }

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

  // Обов'язково: хоч одна покупка, один рахунок, один календарний день (той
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
      case 'noPurchase':
        return t('transactions.ops.needsPurchase')
      default:
        return t('transactions.ops.merge', { count: selectedIds.value.size })
    }
  })

  const merging = ref(false)
  async function mergeSelected() {
    if (!canMerge.value || merging.value) return
    merging.value = true
    try {
      const sel = selectedTransactions.value
      // The receipt takes after a purchase, not after its change.
      const first = sel.find((t) => t.type !== 'transfer') ?? sel[0]
      // Reuse a solo receipt already in the selection (see isMergeable) instead
      // of always creating a fresh one — keeps whatever merchant name it had
      // rather than silently dropping it. If two DIFFERENT solo receipts end up
      // selected together, the first one wins and the other is left behind
      // empty (harmless — an unreferenced receipt is simply invisible, same as
      // one from a scanned-then-fully-detached photo).
      const existingReceiptId = (sel.find((t) => t.receiptId && t.type !== 'transfer') ?? sel.find((t) => t.receiptId))?.receiptId ?? null
      const receiptId =
        existingReceiptId ??
        (
          await receiptsStore.add({
            merchant: null,
            date: first.date,
            currency: first.currency,
            accountId: first.accountId,
          })
        ).id
      for (const t of sel) {
        if (t.receiptId !== receiptId) await transactions.update(t.id, { receiptId })
      }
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
      <span>{{ selectMode ? t('common.cancel') : t('transactions.ops.mergeIntoReceipt') }}</span>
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
          }"
          @click="selectMode ? toggleSelect(row.tx) : !readOnly && openEdit(row.tx)"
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
          :items="row.items"
          :merchant="allReceipts.byId(row.receiptId)?.merchant ?? null"
          :account-name="allAccounts.byId(allReceipts.byId(row.receiptId)?.accountId)?.name ?? null"
          :owner="
            viewAs.mode === 'all'
              ? (profiles.byId(allReceipts.byId(row.receiptId)?.ownerId) ?? null)
              : null
          "
          :read-only="readOnly"
          :row-meta="rowMeta"
          :primary-amount-label="primaryAmountLabel"
          :secondary-amount-label="secondaryAmountLabel"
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
    @include transition();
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

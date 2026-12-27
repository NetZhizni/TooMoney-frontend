<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import FieldRow from '../common/FieldRow.vue'
import Segmented from '../common/Segmented.vue'
import AmountKeypad from './AmountKeypad.vue'
import AccountPickerModal from './AccountPickerModal.vue'
import CategoryPickerModal from './CategoryPickerModal.vue'
import TagPickerModal from './TagPickerModal.vue'
import OperationDateModal from './OperationDateModal.vue'
import RecurrencePicker from '../recurring/RecurrencePicker.vue'
import { useAccountsStore } from '../../stores/accounts'
import { useAllAccountsStore } from '../../stores/allAccounts'
import { useCategoriesStore } from '../../stores/categories'
import { useTagsStore } from '../../stores/tags'
import { useTransactionsStore } from '../../stores/transactions'
import { useSettingsStore } from '../../stores/settings'
import { useTemplatesStore } from '../../stores/templates'
import { useAuthStore } from '../../stores/auth'
import { useProfilesStore } from '../../stores/profiles'
import { useAllReceiptsStore } from '../../stores/allReceipts'
import { usePeriodStore } from '../../stores/period'
import { usePopupsStore } from '../../stores/popups'
import { useToastsStore } from '../../stores/toasts'
import { convertAmountOrNull } from '../../db/exchangeRates'
import { advance, occurrenceId } from '../../db/recurring'
import { atomically } from '../../db/sync'
import { useLatestRun } from '../../composables/useLatestRun'
import { useBudgetAlert } from '../../composables/useBudgetAlert'
import { haptic } from '../../utils/haptics'
import { dateFromKey, dateKey, dateKeyToTimestamp, endOfDay, formatMoney, fullDateLabel } from '../../utils/format'
import { isValidAmount, roundMoney } from '../../utils/money'
import { resolveAccountLabel } from '../../utils/accountLabel'
import { resolveCategoryCurrency } from '../../utils/currencies'
import { recentCategorySideCurrencies, recordedCategorySideCurrency } from '../../utils/transactionAmounts'
import { currencyChoices } from '../../utils/currencies'
import { useFavoriteCurrenciesStore } from '../../stores/favoriteCurrencies'
import CurrencyPickerModal from '../layout/CurrencyPickerModal.vue'
import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON, isCrossProfileTransfer } from '../../utils/transferAnalytics'
import { exchangeOf, type ExchangeStart } from '../../utils/exchange'
import { duplicatePresetFrom, type TransactionDuplicatePreset } from '../../utils/transactionDuplicate'
import { recurrenceLabel } from '../../utils/recurrence'
import { t } from '../../i18n'
import type { Transaction, TransactionType, RecurringFrequency } from '../../types/models'
import type { AccountPickerItem } from '../../types/pickerItems'

const props = defineProps<{
  open: boolean
  transaction?: Transaction | null
  presetAccountId?: string
  presetCategoryId?: string
  // Префіл НОВОЇ (ще не збереженої) операції — на відміну від `transaction`
  // (режим редагування, PATCH), ці лише підставляють стартові значення форми
  // при створенні. Використовується розпізнаванням чека (ReceiptEditModal's
  // scanFile-режим) для передачі того, що вже визначив Gemini, залишаючи саме
  // збереження на користувачі (рахунок все одно обирає він).
  presetAmount?: number
  presetNote?: string
  presetType?: TransactionType
  presetDate?: number
  // Для переказу (presetType: 'transfer') — рахунок призначення, і, разом з
  // presetToAmount, друге число дво-валютного калькулятора (переказ між
  // різними валютами чи операція проти категорії з фіксованою валютою — див.
  // isDualCurrency нижче). Обидва самі по собі використовуються лише
  // "Дублювати" (handleDuplicate), яке передає їх через popups.ts.
  presetToAccountId?: string
  presetToAmount?: number
  // Валюта, в якій оригінал (дубльована операція чи шаблон) записав свою
  // "категорійну" суму — копія зберігає її, доки не змінено тип, категорію чи
  // рахунок (див. recordedOrigin нижче).
  presetToCurrency?: string
  // Разом з presetAmount/presetNote/... — тримає нову операцію в тій самій
  // групі "чек", якщо форму відкрито через "Редагувати" на розпізнаному
  // драфті (див. ReceiptEditModal.vue). Може бути ще не заведеним у БД чеком
  // (`null`) — сама лише локальна ідентифікація для лока полів нижче,
  // прив'язка ставиться реально лише при фактичному збереженні операції.
  presetReceiptId?: string | null
  // Приховує кнопку "Додати в чек" — коли цей примірник форми сам вкладений
  // всередину ReceiptEditModal.vue (редагування суми/категорії операції, яка
  // вже є частиною чека, що зараз редагується), відкривати звідти ще один
  // рівень "додати в чек" нема сенсу.
  disableAddToReceipt?: boolean
  // Для ReceiptEditModal.vue's scanFile-режиму: тип/рахунок/дата все одно
  // локаються так, ніби чек вже існує (навіть якщо presetReceiptId ще null —
  // сам рядок чека там з'являється лише по "Зберегти"), а submit() НЕ пише
  // нічого в transactions store — натомість віддає введені поля назовні через
  // `draftSaved`, щоб викликач сам вирішив, коли (і чи) вони стануть
  // справжньою операцією. Так розпізнаний, але ще не підтверджений пункт чека
  // не з'являється в БД просто від того, що йому підібрали категорію.
  deferSave?: boolean
  // Разом з deferSave: валюта самого чека (lei на чеку, оплаченому
  // гривневою карткою). Калькулятор тоді працює в ній, одним числом, без
  // другої суми — повернена через draftSaved сума теж у ній, а частку у
  // валюті рахунку рахує вже ReceiptEditModal.vue (utils/receiptSplit.ts).
  draftCurrency?: string
  // Booking one due occurrence of a requireConfirm recurring template (see
  // views/RecurringView.vue): the form opens prefilled from the template
  // (presets above, plus presetTagIds), the saved operation is linked back
  // to it via templateId, and the template then moves on past `date` — the
  // occurrence's own date, which the user may well book under another one.
  occurrence?: { templateId: string; date: number } | null
  presetTagIds?: string[]
}>()
const emit = defineEmits<{
  close: []
  saved: []
  deleted: []
  // Дублювати не пише в БД саму — лише віддає стартові значення для НОВОЇ
  // операції назовні (див. handleDuplicate), щоб той, хто тримає цю форму
  // (App.vue/popups.ts, чи ReceiptEditModal.vue для пункту чека), закрив цю
  // й відкрив іншу (чи ту саму, наново) вже в режимі створення.
  duplicateRequested: [TransactionDuplicatePreset]
  addToReceipt: []
  // "Обмін" на переказі — збереженому чи ще не створеному (див. toExchange).
  toExchange: [ExchangeStart]
  draftSaved: [{ type: 'expense' | 'income'; note: string | null; amount: number; categoryId: string; subcategoryId: string | null }]
}>()

const router = useRouter()
const accounts = useAccountsStore()
const allAccountsStore = useAllAccountsStore()
const categories = useCategoriesStore()
const tagsStore = useTagsStore()
const transactions = useTransactionsStore()
const settings = useSettingsStore()
const favoriteCurrencies = useFavoriteCurrenciesStore()
const templates = useTemplatesStore()
const authStore = useAuthStore()
const profilesStore = useProfilesStore()
const allReceiptsStore = useAllReceiptsStore()

// A transfer initiated by another profile (we're only the counterparty) is
// read-only here: the backend only lets the owning profile PATCH/DELETE it
// (see patchTransaction.js/removeTransaction.js), and re-purposing the full
// editable form for someone else's transaction
// looked confusing (source/destination account pickers can't resolve a
// foreign account the same way). Show a simple summary instead.
const isForeign = computed(() => !!props.transaction && props.transaction.ownerId !== authStore.uid)

// The source account's own Settings → "Формат валюти" override, for the
// read-only foreign-transfer amount below — looked up from the whole-family
// list since this account (the OTHER profile's) never appears in `accounts`.
const foreignAmountCurrencyDisplay = computed(() =>
  props.transaction ? allAccountsStore.byId(props.transaction.accountId)?.currencyDisplay : undefined,
)

const initiatorName = computed(() =>
  props.transaction ? profilesStore.byId(props.transaction.ownerId)?.displayName ?? '?' : '?',
)

// Both an already-saved grouped transaction (props.transaction.receiptId) and
// a not-yet-saved one being created from a receipt-scan draft
// (props.presetReceiptId — see ReceiptEditModal.vue's scanFile-режим) must
// keep the same account/date as the rest of their receipt:
// fin.receipts.account_id/date is the group's single source of truth (same
// file), so letting
// this form silently diverge one operation's account/date from it would
// break the "same account, same day" invariant the whole feature relies on.
// The Витрата/Дохід/Переказ toggle is locked too — a receipt only ever
// groups expense/income operations (see scanReceipt.js's normalizeOperation
// and the "merge" flow in OperationsDataView.vue, both of which already
// exclude transfers), so switching type here would either silently break
// that or turn a grouped item into a transfer with nowhere to go.
// `locallyDetached` lets an explicit "Відв'язати" lift the lock immediately,
// without waiting for `props.transaction` (a snapshot handed down by the
// popups store, not itself reactive to this component's own writes) to
// catch up. `deferSave` locks the same way even with no `presetReceiptId` at
// all yet — a scan draft's chek may not be a real fin.receipts row until
// "Зберегти" (see ReceiptEditModal.vue), but its account/date/type are
// already just as fixed.
const locallyDetached = ref(false)
const lockedReceiptId = computed(() => props.transaction?.receiptId ?? props.presetReceiptId ?? null)
const lockedByReceipt = computed(() => !locallyDetached.value && (!!lockedReceiptId.value || !!props.deferSave))
const lockedReceipt = computed(() => (lockedReceiptId.value ? allReceiptsStore.byId(lockedReceiptId.value) ?? null : null))

// In an exchange (see utils/exchange.ts) rather than a receipt: both of the
// transfer's accounts are the exchange's to set, not only the first.
const lockedByExchange = computed(
  () =>
    lockedByReceipt.value &&
    !!lockedReceiptId.value &&
    exchangeOf(lockedReceipt.value, transactions.all.filter((tx) => tx.receiptId === lockedReceiptId.value)) !== null,
)
const lockHint = computed(() => {
  const named = lockedReceipt.value?.merchant ? ` «${lockedReceipt.value.merchant}»` : ''
  return lockedByExchange.value ? t('transactions.form.exchangeLockHint', { name: named }) : t('transactions.form.receiptLockHint', { merchant: named })
})

// A transfer between the user's own accounts can be one of several amounts
// changed at once: "Обмін" goes on from what's entered here.
const canExchange = computed(
  () =>
    form.type === 'transfer' &&
    !lockedByReceipt.value &&
    !props.occurrence &&
    !(props.transaction && isCrossProfileTransfer(props.transaction)) &&
    (!destAccount.value || destAccount.value.ownerId === authStore.uid),
)
function toExchange() {
  emit('toExchange', {
    txId: props.transaction?.id ?? null,
    accountId: form.accountId,
    toAccountId: form.toAccountId,
    amount: form.amount ?? null,
    // For a new one, the second amount may be no more than the day's rate's
    // guess for this one amount: the whole sum received is asked for instead.
    toAmount: props.transaction ? ((isDualCurrency.value ? form.toAmount : form.amount) ?? null) : null,
    date: dateKeyToTimestamp(form.date || dateKey(Date.now()), props.transaction?.date ?? Date.now()),
  })
}

async function detachFromReceipt() {
  if (!props.transaction) return
  await transactions.update(props.transaction.id, { receiptId: null })
  locallyDetached.value = true
}

const transferDestinations = computed<AccountPickerItem[]>(() => {
  const own = accounts.active
    .filter((a) => a.id !== form.accountId)
    .map((a) => ({
      id: a.id,
      name: `${a.name} (${a.currency})`,
      icon: a.icon,
      color: a.color,
      currency: a.currency,
      currencyDisplay: a.currencyDisplay,
      balance: accounts.balanceOf(a),
      type: a.type,
    }))
  const foreign = allAccountsStore.all
    .filter((a) => a.ownerId !== authStore.uid && !a.archived)
    .map((a) => ({
      id: a.id,
      name: `${a.name} (${a.currency})`,
      icon: a.icon,
      color: a.color,
      currency: a.currency,
      currencyDisplay: a.currencyDisplay,
      type: a.type,
      ownerId: a.ownerId,
    }))
  return [...own, ...foreign]
})

// Own accounts as "З рахунку" picker rows — every account type mixed
// together, grouped by AccountPickerModal itself (by type, as on Рахунки).
const fromPickerItems = computed<AccountPickerItem[]>(() =>
  accounts.active.map((a) => ({
    id: a.id,
    name: a.name,
    icon: a.icon,
    color: a.color,
    currency: a.currency,
    currencyDisplay: a.currencyDisplay,
    balance: accounts.balanceOf(a),
    type: a.type,
  })),
)

const isEdit = computed(() => !!props.transaction)

// Without at least one account there is nowhere to record money moving from/to,
// so the form itself would be permanently invalid — guide the user to create
// one first instead of showing an empty, always-erroring select.
const noAccounts = computed(() => accounts.active.length === 0)

function goCreateAccount() {
  emit('close')
  router.push('/accounts')
}

function todayDateInputValue(ts?: number): string {
  return dateKey(ts ?? Date.now())
}

// A category preset (from "Додати операцію" in the category detail sheet) may
// itself be a subcategory — resolve it to its top-level parent + sub id.
// Rebuilt fresh (not just once at setup) since this component stays
// permanently mounted and reused across pages — see the `open` watch below.
function buildForm() {
  const presetCategory = props.presetCategoryId ? categories.byId(props.presetCategoryId) : undefined
  const presetTopCategoryId = presetCategory ? presetCategory.parentId ?? presetCategory.id : undefined
  const presetSubcategoryId = presetCategory?.parentId ? presetCategory.id : undefined
  const initialType = (props.transaction?.type ?? props.presetType ?? (presetCategory?.kind === 'income' ? 'income' : 'expense')) as TransactionType

  // Opened straight into a category (e.g. "Додати операцію" from that
  // category's page) with no explicit account context — offer the same
  // history-based guess a manual category pick would (see applyAutoAccount).
  const autoAccountId =
    !props.transaction && !props.presetAccountId && presetTopCategoryId
      ? mostUsedAccountForCategory(presetTopCategoryId, presetSubcategoryId)
      : undefined

  // Mirror image of the above: opened straight into an account (e.g.
  // "Додати операцію" from that account's page, on "Рахунки") with no
  // explicit category — guess the category most often paired with it.
  const autoCategoryId =
    !props.transaction && !props.presetCategoryId && props.presetAccountId && initialType !== 'transfer'
      ? mostUsedCategoryForAccount(props.presetAccountId, initialType)
      : undefined

  return {
    type: initialType,
    accountId: props.transaction?.accountId ?? props.presetAccountId ?? autoAccountId ?? accounts.active[0]?.id ?? '',
    toAccountId: props.transaction?.toAccountId ?? props.presetToAccountId ?? '',
    categoryId: props.transaction?.categoryId ?? presetTopCategoryId ?? autoCategoryId ?? '',
    subcategoryId: props.transaction?.subcategoryId ?? presetSubcategoryId ?? '',
    amount: props.transaction?.amount ?? props.presetAmount ?? (undefined as number | undefined),
    toAmount: props.transaction?.toAmount ?? props.presetToAmount ?? (undefined as number | undefined),
    date: todayDateInputValue(props.transaction?.date ?? props.presetDate),
    note: props.transaction?.note ?? props.presetNote ?? '',
    tagIds: props.transaction?.tagIds ?? (props.presetTagIds ? [...props.presetTagIds] : ([] as string[])),
    makeRecurring: false,
    frequency: 'monthly' as RecurringFrequency,
    interval: 1,
    endDate: '',
  }
}

const form = reactive(buildForm())

// Set once the user explicitly picks a "from" account in this form session —
// blocks the category-based auto-guess below from overwriting a deliberate choice.
const accountTouched = ref(false)

// Which picker popup is open, if any. Account picking distinguishes
// 'from'/'to' (transfers need both); category picking has only one slot.
const showAccountPicker = ref<'from' | 'to' | null>(null)
const showCategoryPicker = ref(false)
const showTagPicker = ref(false)
const showDatePicker = ref(false)
const showEndDatePicker = ref(false)

// Bumped on every (re)open and used as AmountKeypad's `:key` — the keypad
// keeps its typed expression as purely-internal state (see AmountKeypad.vue),
// so remounting it is the simplest reliable way to reset that state back to
// this transaction's amount instead of racing an imperative reset() against
// the modal's open transition.
const formResetKey = ref(0)

// True only while the `open` watcher below is rebuilding `form` — lets the
// sync watcher on dualPrimaryIsToAmount (further down) tell a fresh form
// apart from the user switching category/account/type mid-session.
let resettingForm = false

// Bumped on every account pick and every (re)open, so a keepCategorySide
// still waiting on its rate knows it's been overtaken.
let refileSeq = 0

// Reused across pages/openings (see popups store) — re-derive the form from
// the current props every time it's (re)opened, otherwise a second open would
// keep showing whatever the first edit left behind.
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    refileSeq++
    resettingForm = true
    try {
      Object.assign(form, buildForm())
      // Inside the guard too: these can flip dualPrimaryIsToAmount as well.
      pickedToCurrency.value = receiptSideCurrency()
      recordedOrigin.value = recordedOriginFor()
    } finally {
      resettingForm = false
    }
    accountTouched.value = false
    parkedPicks.clear()
    locallyDetached.value = false
    showAccountPicker.value = null
    showCategoryPicker.value = false
    showTagPicker.value = false
    showToCurrencyPicker.value = false
    showDatePicker.value = false
    showEndDatePicker.value = false
    formResetKey.value++
  },
)

const sourceAccount = computed(() => accounts.all.find((a) => a.id === form.accountId))
const destAccount = computed(
  () => accounts.all.find((a) => a.id === form.toAccountId) ?? allAccountsStore.byId(form.toAccountId),
)
// A receipt draft is entered in the receipt's own currency (see draftCurrency).
const draftInOwnCurrency = computed(() => !!props.deferSave && !!props.draftCurrency)
const currency = computed(() => (draftInOwnCurrency.value ? props.draftCurrency! : sourceAccount.value?.currency ?? settings.baseCurrency))
const isCrossCurrencyTransfer = computed(
  () => form.type === 'transfer' && !!destAccount.value && destAccount.value.currency !== currency.value,
)

// Declared here (rather than down by the rest of the category-picking state)
// so the dual-currency block right below — including an `immediate: true`
// watcher that reads it synchronously during setup — can reference it
// without a temporal-dead-zone error.
const selectedCategory = computed(() => categories.byId(form.categoryId))
const currentCategoryCurrency = computed(() =>
  selectedCategory.value ? resolveCategoryCurrency(selectedCategory.value, settings.baseCurrency, transactions.all) : undefined,
)

// The operation this form reopens, when it reopens one: the one being
// edited, or the one being duplicated / the recurring template being booked
// (props.presetToCurrency) — as first filed in the form, with the currency
// its category side was recorded in (see utils/transactionAmounts.ts's
// recordedCategorySideCurrency). A category's currency can change after the
// fact (see Category.currency), and reopening an older operation must
// neither re-read its second amount in the new currency nor start asking
// for a second amount it never had. So while the form still files it the
// same way (type and category unchanged — see categorySideCurrency), that
// recorded currency stands; once either changes, it's being re-filed and
// follows the category's current currency like any new operation. The
// account isn't part of it: paying from another account doesn't change what
// was bought (see keepCategorySide). Set on every open (see the `open` watcher).
interface RecordedOrigin {
  type: TransactionType
  categoryId: string
  currency: string
}
function recordedOriginFor(): RecordedOrigin | null {
  const currency = props.transaction ? recordedCategorySideCurrency(props.transaction) : props.presetToCurrency
  if (!currency || form.type === 'transfer') return null
  return { type: form.type, categoryId: form.categoryId, currency }
}
const recordedOrigin = ref<RecordedOrigin | null>(recordedOriginFor())

// A currency picked for THIS operation's category side with the chips above
// the keypad (see toCurrencyOptions) — the price was in lei this time, say.
// Overrides both the recorded currency and the category's main one, and
// stays put if the category or account is changed afterwards: it describes
// the purchase, not where it's filed. Never touches the category itself.
// Null until the user picks one; reset on every open (see the `open` watcher).
const pickedToCurrency = ref<string | null>(null)

// An operation of a receipt paid in another currency than its account's (a
// lei receipt off a hryvnia card — see Receipt.currency) is always priced in
// the receipt's currency on the category side, whatever category it's filed
// under: so that's where pickedToCurrency starts on open, for an operation
// of such a receipt being edited or added to it ("Додати операцію" on a
// receipt still short of its total, see ReceiptGroupCard.vue).
function receiptSideCurrency(): string | null {
  if (props.deferSave) return null
  const receipt = lockedReceipt.value
  const accountCurrency = accounts.all.find((a) => a.id === form.accountId)?.currency
  if (!receipt?.currency || !accountCurrency || receipt.currency === accountCurrency) return null
  return receipt.currency
}

// The currency of the expense/income's category side: the one picked for
// this operation, else the recorded one above while it still applies, else
// the category's own (main) currency.
const categorySideCurrency = computed(() => {
  if (pickedToCurrency.value) return pickedToCurrency.value
  const origin = recordedOrigin.value
  if (origin && form.type === origin.type && form.categoryId === origin.categoryId) {
    return origin.currency
  }
  return currentCategoryCurrency.value
})

// An expense/income against a category with its own fixed currency
// (different from the source account's) gets the same two-value calculator
// as a cross-currency transfer — see AmountKeypad.vue's `dual` mode. A
// category's currency always resolves to *something* now (defaults to the
// base currency — see utils/currencies.ts's resolveCategoryCurrency), so this
// also doubles as the old per-transaction "Сума зарахування" manual-rate
// override: whenever the account's currency differs from the base currency
// and the category was left at its default, this fires the same as it used
// to for "any foreign-currency operation".
// Never for a receipt draft (deferSave): it only ever hands back one amount
// (see submit), and ReceiptEditModal.vue works out the account's side itself.
const isCrossCurrencyCategory = computed(
  () =>
    !props.deferSave &&
    form.type !== 'transfer' &&
    !!selectedCategory.value &&
    !!categorySideCurrency.value &&
    categorySideCurrency.value !== currency.value,
)
const isDualCurrency = computed(() => isCrossCurrencyTransfer.value || isCrossCurrencyCategory.value)
// Income into a fixed-currency category is naturally thought of "amount-first"
// in the category's own currency (e.g. "$100 from the deposit"), with the
// account side derived — the opposite order from every other case (expense,
// and transfers), where the primary tile stays the source/account currency,
// unchanged from today. When true, the keypad's PRIMARY tile is bound to
// `form.toAmount` instead of `form.amount`.
const dualPrimaryIsToAmount = computed(() => isCrossCurrencyCategory.value && form.type === 'income')

// The keypad's primary tile keeps showing the number already on it when this
// flips (e.g. income: UAH category -> USD category and back), but from then
// on it's bound to the *other* form field — so carry that number over, or the
// form would silently save a different amount than the one on screen (the
// stale converted value left in `form.amount`, or no `toAmount` at all).
// Skipped while the form is being rebuilt on open: the keypad is remounted
// then and re-reads its value from the right field via `initial-value`.
// `sync` so that check sees the very assignment that caused the flip.
watch(
  dualPrimaryIsToAmount,
  (primaryIsToAmount) => {
    if (resettingForm) return
    if (primaryIsToAmount) form.toAmount = form.amount
    else form.amount = form.toAmount
  },
  { flush: 'sync' },
)
const dualOtherCurrency = computed(() =>
  isCrossCurrencyTransfer.value ? destAccount.value?.currency : selectedCategory.value ? categorySideCurrency.value : undefined,
)

// --- the currency chips above the keypad: which currency this expense/income
// was in. Built on the spot, no setup: the category's main currency first,
// then the ones this category's operations were recently recorded in (a move
// or a trip shows up here by itself), the account's own (= no conversion, a
// single amount), the favourite currencies (the same ones the currency
// picker pins), and "Інша…" for anything else — for this operation only.
const showToCurrencyPicker = ref(false)

const toCurrencyOptions = computed<string[]>(() => {
  // A receipt draft (deferSave) only ever hands its amount back (see submit),
  // so there's no second amount to pick a currency for.
  if (form.type === 'transfer' || !selectedCategory.value || props.deferSave) return []
  return currencyChoices({
    main: currentCategoryCurrency.value,
    // transactions.all is already newest first.
    recent: recentCategorySideCurrencies(transactions.all, form.categoryId, () => currentCategoryCurrency.value),
    account: currency.value,
    favorites: favoriteCurrencies.codes,
    active: categorySideCurrency.value,
  })
})

function pickToCurrency(code: string) {
  pickedToCurrency.value = code
}
const dualPrimaryCurrency = computed(() => (dualPrimaryIsToAmount.value ? dualOtherCurrency.value : currency.value))
const dualSecondaryCurrency = computed(() => (dualPrimaryIsToAmount.value ? currency.value : dualOtherCurrency.value))

// Same "which entity actually owns this tile's currency" mapping as
// dualOtherCurrency/dualPrimaryCurrency/dualSecondaryCurrency above, just
// reading each entity's own Settings → "Формат валюти" override instead of
// its currency code — fed into AmountKeypad's `currency-display`/
// `dual.currencyDisplay` below so the calculator shows the same style
// AccountCard.vue/CategoryTile.vue etc. already do for that same account/category.
const accountCurrencyDisplay = computed(() => (draftInOwnCurrency.value ? undefined : sourceAccount.value?.currencyDisplay))
// The category's own override only while the tile is in the category's own
// (current) currency — not for one recorded in a currency it has since left.
const dualOtherCurrencyDisplay = computed(() =>
  isCrossCurrencyTransfer.value
    ? destAccount.value?.currencyDisplay
    : categorySideCurrency.value === currentCategoryCurrency.value
      ? selectedCategory.value?.currencyDisplay
      : undefined,
)
const primaryCurrencyDisplay = computed(() => (dualPrimaryIsToAmount.value ? dualOtherCurrencyDisplay.value : accountCurrencyDisplay.value))
const secondaryCurrencyDisplay = computed(() => (dualPrimaryIsToAmount.value ? accountCurrencyDisplay.value : dualOtherCurrencyDisplay.value))

// Exchange rate between the dual calculator's two tiles (secondary units per
// 1 primary unit) — AmountKeypad.vue's `dual` mode uses this to keep the
// untouched tile tracking the other one; it owns deriving/touching the
// actual amounts itself (see its `dual.rate` prop). Null while the pair's
// rate is loading, and when there's none on the device at all (offline, no
// snapshot yet): the second amount is then never made up at 1:1, it has to
// be typed in (see `error`). Only the latest lookup lands — a slow one for
// a currency picked before (USD still downloading while EUR's came from
// the cache) must not overwrite the rate of the pair now on screen.
const dualRate = ref<number | null>(null)
const dualRateLoading = ref(false)
const rateRun = useLatestRun()
watch(
  [() => form.date, dualPrimaryCurrency, dualSecondaryCurrency, isDualCurrency],
  async () => {
    const run = rateRun.start()
    dualRate.value = null
    if (!isDualCurrency.value || !dualPrimaryCurrency.value || !dualSecondaryCurrency.value || !form.date) {
      dualRateLoading.value = false
      return
    }
    dualRateLoading.value = true
    const when = dateFromKey(form.date).getTime()
    const rate = await convertAmountOrNull(1, dualPrimaryCurrency.value, dualSecondaryCurrency.value, when).catch(() => null)
    if (!rateRun.isCurrent(run)) return
    dualRate.value = rate
    dualRateLoading.value = false
  },
  { immediate: true },
)
const dualRateMissing = computed(() => isDualCurrency.value && !dualRateLoading.value && dualRate.value == null)

const dualConfig = computed(() => {
  if (!isDualCurrency.value || !dualSecondaryCurrency.value) return undefined
  return {
    label: t('transactions.form.credited'),
    currency: dualSecondaryCurrency.value,
    currencyDisplay: secondaryCurrencyDisplay.value,
    value: dualPrimaryIsToAmount.value ? form.amount : form.toAmount,
    rate: dualRate.value,
  }
})

function setDualPrimary(v?: number) {
  if (dualPrimaryIsToAmount.value) form.toAmount = v
  else form.amount = v
}
function setDualSecondary(v?: number) {
  if (dualPrimaryIsToAmount.value) form.amount = v
  else form.toAmount = v
}

const kindForCategories = computed(() => (form.type === 'income' ? 'income' : 'expense'))
const topCategories = computed(() => categories.topLevel(kindForCategories.value))
const subcategories = computed(() => (selectedCategory.value ? categories.childrenOf(selectedCategory.value.id) : []))

function pickCategory(id: string) {
  form.categoryId = id
  form.subcategoryId = ''
  applyAutoAccount(id)
}
function pickSubcategory(id: string) {
  form.subcategoryId = form.subcategoryId === id ? '' : id
  applyAutoAccount(form.categoryId, form.subcategoryId || undefined)
}

// Best-guess "from" account for a category — the account most often used for
// it in the past (ties favor the more recent transaction, since
// transactions.all is already sorted newest-first). Only ever offered while
// creating a new transaction, and never once the user has picked an account
// themselves in this form session.
function applyAutoAccount(categoryId: string, subcategoryId?: string) {
  if (isEdit.value || props.presetAccountId || accountTouched.value) return
  const guess = mostUsedAccountForCategory(categoryId, subcategoryId)
  if (guess) form.accountId = guess
}

function mostUsedAccountForCategory(categoryId: string, subcategoryId?: string): string | undefined {
  const activeIds = new Set(accounts.active.map((a) => a.id))
  const matches = transactions.all.filter(
    (t) =>
      t.type !== 'transfer' &&
      (subcategoryId ? t.subcategoryId === subcategoryId : t.categoryId === categoryId) &&
      activeIds.has(t.accountId),
  )
  if (!matches.length) return undefined
  const counts = new Map<string, number>()
  for (const t of matches) counts.set(t.accountId, (counts.get(t.accountId) ?? 0) + 1)
  let bestId: string | undefined
  let bestCount = 0
  for (const t of matches) {
    const count = counts.get(t.accountId)!
    if (count > bestCount) {
      bestCount = count
      bestId = t.accountId
    }
  }
  return bestId
}

// Mirror of mostUsedAccountForCategory: the top-level category most often
// paired with this account for a given operation type — used to prefill the
// form when it's opened straight from an account (see buildForm above).
function mostUsedCategoryForAccount(accountId: string, kind: 'income' | 'expense'): string | undefined {
  const matches = transactions.all.filter((t) => t.type === kind && t.accountId === accountId && !!t.categoryId)
  if (!matches.length) return undefined
  const counts = new Map<string, number>()
  for (const t of matches) counts.set(t.categoryId!, (counts.get(t.categoryId!) ?? 0) + 1)
  let bestId: string | undefined
  let bestCount = 0
  for (const t of matches) {
    const count = counts.get(t.categoryId!)!
    if (count > bestCount) {
      bestCount = count
      bestId = t.categoryId
    }
  }
  return bestId
}

// Only a genuine user click on the type toggle below should clear the
// category — NOT `watch(() => form.type, …)`: that would also fire from the
// `Object.assign(form, buildForm())` reset above whenever the freshly built
// type differs from whatever was left over from the form's previous opening
// (e.g. a preset income category after the form was last used for an
// expense), wiping out the very categoryId buildForm() just computed for
// that preset — the category would fail to prefill on exactly that first
// open, then work again next time (buildForm's type would already match).
//
// Each type keeps its own "to" side while the form is open: an expense's
// category, an income's (a list of its own) and a transfer's destination
// account. Switching parks the current type's pick and brings back the one
// the target type had, so a stray tap on the toggle is undone by tapping
// back. Saving only reads the active type's fields (see submit), so a parked
// pick never ends up in the operation. Cleared on every open.
type ToSidePick = Pick<typeof form, 'categoryId' | 'subcategoryId' | 'toAccountId'>
const parkedPicks = new Map<TransactionType, ToSidePick>()

function setType(type: TransactionType) {
  if (form.type === type) return
  parkedPicks.set(form.type, { categoryId: form.categoryId, subcategoryId: form.subcategoryId, toAccountId: form.toAccountId })
  const back = parkedPicks.get(type)
  form.type = type
  form.categoryId = back?.categoryId ?? ''
  form.subcategoryId = back?.subcategoryId ?? ''
  // Not one the "from" account has since become.
  form.toAccountId = back && back.toAccountId !== form.accountId ? back.toAccountId : ''
}

const typeSegmentOptions = computed(() => [
  { value: 'expense', label: t('categories.form.expenseType') },
  { value: 'income', label: t('categories.form.incomeType') },
  { value: 'transfer', label: t('transactions.form.typeTransfer') },
])

// ---------- "Від кого / кому" split header ----------

const amountTypeLabel = computed(() =>
  form.type === 'expense' ? t('categories.form.expenseType') : form.type === 'income' ? t('categories.form.incomeType') : t('transactions.form.typeTransfer'),
)

const fromLabel = computed(() => (form.type === 'transfer' ? t('transactions.form.fromAccount') : t('transactions.form.account')))
const toLabel = computed(() => (form.type === 'transfer' ? t('transactions.form.toAccount') : t('transactions.form.category')))

const fromIcon = computed(() => sourceAccount.value?.icon ?? 'mdiWalletOutline')
// Left blank (rather than a CSS-var fallback) when nothing's picked yet —
// `.op-half`'s own placeholder style takes over then. What IS set here is
// always a plain hex from account/category data, never a var() reference, so
// it's safe to hand straight to an SVG fill attribute.
const fromColor = computed(() => sourceAccount.value?.color)
const fromName = computed(() => sourceAccount.value?.name ?? t('transactions.form.chooseAccount'))

const toIcon = computed(() =>
  form.type === 'transfer' ? destAccount.value?.icon ?? 'mdiWalletOutline' : selectedCategory.value?.icon ?? 'mdiShapeOutline',
)
const toColor = computed(() =>
  form.type === 'transfer' ? destAccount.value?.color : selectedCategory.value?.color,
)
const toName = computed(() =>
  form.type === 'transfer' ? destAccount.value?.name ?? t('transactions.form.chooseAccount') : selectedCategory.value?.name ?? t('transactions.form.chooseCategory'),
)

// The keypad's submit key always wants *some* accent — falls back to the
// transaction type's own color when no account/category is picked yet.
const keypadAccent = computed(() => {
  if (toColor.value) return toColor.value
  if (form.type === 'transfer') return 'var(--transfer)'
  return form.type === 'income' ? 'var(--income)' : 'var(--expense)'
})

function openFromPicker() {
  if (lockedByReceipt.value) return
  showAccountPicker.value = 'from'
}
function openToPicker() {
  if (lockedByExchange.value) return
  if (form.type === 'transfer') showAccountPicker.value = 'to'
  else showCategoryPicker.value = true
}
function selectAccount(id: string) {
  if (showAccountPicker.value === 'to') {
    form.toAccountId = id
  } else {
    const bought = categorySideFigure()
    const prevCurrency = currency.value
    form.accountId = id
    accountTouched.value = true
    void keepCategorySide(bought, prevCurrency)
  }
  showAccountPicker.value = null
}

// What was bought, as the category side has it: its currency, and its amount
// (the second one while that's another currency than the account's, else the
// operation's only one). Null for a transfer, without a category or an amount.
function categorySideFigure(): { currency: string; amount: number } | null {
  if (props.deferSave || form.type === 'transfer' || !selectedCategory.value || !categorySideCurrency.value) return null
  const amount = isCrossCurrencyCategory.value ? form.toAmount : form.amount
  return amount == null ? null : { currency: categorySideCurrency.value, amount }
}

// Paying from another account doesn't change what was bought: the category
// side keeps its currency (categorySideCurrency doesn't look at the account)
// and its amount, and only what the account was charged follows — the same
// figure when the new account is in that currency, else converted at the
// operation's day rate. An income's keypad works this way by itself (its
// primary tile is the category side, see dualPrimaryIsToAmount), but an
// expense's primary tile is the account's, which would otherwise keep its
// number under the new currency (100 € paid by a hryvnia card, moved to a
// euro card, becoming 4 500 €). The keypad is remounted to show both figures.
async function keepCategorySide(bought: { currency: string; amount: number } | null, prevCurrency: string) {
  const seq = ++refileSeq
  const accountCurrency = currency.value
  if (!bought || accountCurrency === prevCurrency) return
  const primaryAmount = () => (dualPrimaryIsToAmount.value ? form.toAmount : form.amount)
  const shown = primaryAmount()
  const when = form.date ? dateFromKey(form.date).getTime() : Date.now()
  const converted = await convertAmountOrNull(bought.amount, bought.currency, accountCurrency, when).catch(() => null)
  // Overtaken while the rate loaded: another account, a reopen, the category
  // side changed, or the amount typed over.
  if (seq !== refileSeq || categorySideCurrency.value !== bought.currency || primaryAmount() !== shown) return
  // No rate on the device: what the account was charged is left to be typed
  // in rather than made up at 1:1.
  form.amount = converted == null ? undefined : roundMoney(converted, accountCurrency)
  form.toAmount = bought.currency === accountCurrency ? undefined : bought.amount
  formResetKey.value++
}

function selectCategory(id: string) {
  pickCategory(id)
  showCategoryPicker.value = false
}

const tagsSummary = computed(() => {
  const names = form.tagIds.map((id) => tagsStore.byId(id)?.name).filter((name): name is string => !!name)
  return names.length ? names.join(', ') : t('transactions.form.noTags')
})

// ---------- Date popup ----------

const recurringSummary = computed(() => recurrenceLabel(form.frequency, form.interval))
// Not while booking an occurrence of an existing template — that operation
// already belongs to a schedule.
const showRecurringInDatePopup = computed(() => !isEdit.value && !props.deferSave && !props.occurrence)

function openDatePicker() {
  if (lockedByReceipt.value) return
  showDatePicker.value = true
}

const error = computed(() => {
  if (!form.accountId) return t('transactions.form.errorChooseAccount')
  if (form.type === 'transfer' && !form.toAccountId) return t('transactions.form.errorChooseDestAccount')
  if (form.type === 'transfer' && form.toAccountId === form.accountId) return t('transactions.form.errorAccountsMustDiffer')
  if (form.type !== 'transfer' && !form.categoryId) return t('transactions.form.errorChooseCategory')
  if (!form.amount || form.amount <= 0) return t('transactions.form.errorAmountPositive')
  if (!isValidAmount(form.amount)) return t('transactions.form.errorAmountTooLarge')
  // The second amount: worked out from the day's rate, or — with no rate on
  // the device — typed in, never assumed equal to the first.
  if (isDualCurrency.value && !(form.toAmount != null && form.toAmount > 0)) {
    if (dualRateMissing.value) return t('transactions.form.errorRateUnavailable')
    if (!dualRateLoading.value) return t('transactions.form.errorAmountPositive')
  }
  if (isDualCurrency.value && form.toAmount != null && !isValidAmount(form.toAmount)) return t('transactions.form.errorAmountTooLarge')
  // An emptied native date input becomes '', and `new Date('')` is an
  // Invalid Date — without this guard the operation would still save with a
  // NaN timestamp and then vanish from every date-grouped list (it sorts
  // unpredictably since NaN comparisons are never true/false consistently).
  if (!form.date) return t('transactions.form.errorChooseDate')
  return ''
})

// Set while a save is being written: a second tap on ✓ (a slow phone, a
// double tap) is ignored instead of saving the operation twice, and a write
// that fails (storage full, a value IndexedDB refuses) says so here instead
// of leaving the form open with no explanation.
const saving = ref(false)
const saveError = ref('')
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) saveError.value = ''
  },
)

async function submit() {
  if (saving.value || error.value || !form.amount || (isDualCurrency.value && dualRateLoading.value && form.toAmount == null)) return
  // Скан-драфт (ReceiptEditModal.vue) — нічого не пишемо в БД тут: віддаємо
  // введені поля назовні, а справжньою операцією (чи ні) вони стануть лише по
  // "Зберегти" самого чека. Тип на цей момент гарантовано не 'transfer' —
  // toggle заблокований (див. lockedByReceipt), поки deferSave true.
  if (props.deferSave) {
    emit('draftSaved', {
      type: form.type as 'expense' | 'income',
      note: form.note.trim() || null,
      amount: form.amount,
      categoryId: form.categoryId,
      subcategoryId: form.subcategoryId || null,
    })
    return
  }
  saving.value = true
  saveError.value = ''
  const before = transactions.all
  let saved: Transaction | undefined
  try {
    saved = await save(form.amount)
    emit('saved')
  } catch (e) {
    console.error('[transaction-form] save failed', e)
    saveError.value = t('transactions.form.saveFailed', { message: (e as Error)?.message ?? String(e) })
  } finally {
    saving.value = false
  }
  if (saved) announceSaved(saved, before)
}

const popups = usePopupsStore()
const toasts = useToastsStore()
const period = usePeriodStore()
const budgetAlert = useBudgetAlert()

/**
 * After a save: the Operations list finds the operation (see
 * popups.markSaved), and a buzz confirms it, or warns when this save just
 * took its category past the month's budget, which a toast then names.
 */
function announceSaved(saved: Transaction, before: readonly Transaction[]) {
  popups.markSaved(saved.id, saved.date)
  const overrun = budgetAlert.overrun(saved, before)
  if (!overrun) {
    haptic('success')
    return
  }
  haptic('warning')
  toasts.show({
    text: t('budget.overToast', { name: overrun.category.name, amount: formatMoney(overrun.over, overrun.currency) }),
    actionLabel: t('layout.nav.budget'),
    onAction: () => {
      period.set(overrun.year, overrun.month)
      void router.push('/budget')
    },
  })
}

/** Writes the operation; resolves to it as saved. */
async function save(amount: number): Promise<Transaction | undefined> {
  // The day picked, at the operation's own time of day when it's being
  // edited (now's for a new one) — see dateKeyToTimestamp.
  const when = dateKeyToTimestamp(form.date, props.transaction?.date ?? Date.now())

  const payload = {
    type: form.type,
    date: when,
    accountId: form.accountId,
    toAccountId: form.type === 'transfer' ? form.toAccountId : undefined,
    toOwnerId: form.type === 'transfer' ? destAccount.value?.ownerId : undefined,
    categoryId: form.type !== 'transfer' ? form.categoryId : undefined,
    subcategoryId: form.type !== 'transfer' ? form.subcategoryId || null : null,
    amount,
    toAmount: isDualCurrency.value ? form.toAmount : undefined,
    // Recorded with the amount, so a later change of the category's currency
    // never re-reads it — see Transaction.toCurrency.
    toCurrency: isDualCurrency.value && form.toAmount != null ? dualOtherCurrency.value : undefined,
    currency: currency.value,
    note: form.note.trim() || undefined,
    // `form` is a Vue reactive() object, so `form.tagIds` is a reactive Proxy
    // array, not a plain one — Dexie's `put()` structured-clones the payload
    // straight into IndexedDB, which throws DataCloneError on a Proxy (same
    // reason stores/transactions.ts's update() has to toRaw() `current`
    // before merging it in). Every other field here is a primitive, so this
    // is the one that needs unwrapping; spreading into a fresh array does that.
    tagIds: [...form.tagIds],
  }

  if (isEdit.value && props.transaction) {
    return transactions.update(props.transaction.id, payload)
  }
  // The operation and what it moves along (the template it books, or the
  // one it starts) are written together or not at all.
  return atomically(async () => {
    // receiptId only ever comes from a preset (new operation created from a
    // receipt-scan draft) — never spread into the shared `payload` above, so
    // editing an already-grouped transaction can't have it silently cleared.
    // A booked occurrence gets the id every device derives for it (see
    // occurrenceId), so booking it on two of them still makes one operation.
    const added = await transactions.add(
      { ...payload, receiptId: props.presetReceiptId ?? null, templateId: props.occurrence?.templateId },
      props.occurrence ? { id: occurrenceId(props.occurrence.templateId, props.occurrence.date) } : undefined,
    )
    if (props.occurrence) {
      await templates.passOccurrence(props.occurrence.templateId, props.occurrence.date)
    } else if (form.makeRecurring) {
      // The whole of the end day counts, whatever time of day the occurrences carry.
      const endDate = form.endDate ? endOfDay(dateFromKey(form.endDate).getTime()) : null
      const interval = Math.max(1, Math.round(form.interval) || 1)
      await templates.add({
        type: form.type,
        accountId: form.accountId,
        toAccountId: payload.toAccountId,
        categoryId: payload.categoryId,
        subcategoryId: payload.subcategoryId,
        amount,
        toAmount: payload.toAmount ?? null,
        toCurrency: payload.toCurrency ?? null,
        currency: currency.value,
        note: payload.note,
        tagIds: [...form.tagIds],
        frequency: form.frequency,
        interval,
        startDate: when,
        endDate,
        nextDate: advance(when, form.frequency, interval),
        active: true,
      })
    }
    return added
  })
}

function handleDuplicate() {
  if (!props.transaction) return
  emit('duplicateRequested', duplicatePresetFrom(props.transaction))
}
</script>

<template>
  <Modal :open="open" :title="isForeign ? t('transactions.form.typeTransfer') : isEdit ? t('transactions.form.editTitle') : t('transactions.form.newTitle')" @close="emit('close')" wide top>
    <div v-if="isForeign && props.transaction" class="foreign-view">
      <div class="foreign-summary">
        <IconCircle icon="mdiSwapHorizontal" :color="TRANSFER_CATEGORY_COLOR" :size="44" />
        <div class="foreign-text">
          <span class="foreign-title">{{ t('transactions.form.transferFrom', { name: initiatorName }) }}</span>
          <span class="foreign-sub">
            {{ resolveAccountLabel(props.transaction.accountId, authStore.uid, allAccountsStore.all, profilesStore.all) }}
            →
            {{ resolveAccountLabel(props.transaction.toAccountId, authStore.uid, allAccountsStore.all, profilesStore.all) }}
          </span>
        </div>
      </div>

      <div class="foreign-amount">{{ formatMoney(props.transaction.amount, props.transaction.currency, { currencyDisplay: foreignAmountCurrencyDisplay }) }}</div>
      <p class="foreign-date">{{ fullDateLabel(new Date(props.transaction.date)) }}</p>
      <p v-if="props.transaction.note" class="foreign-note">{{ props.transaction.note }}</p>

      <p class="hint foreign-hint">{{ t('transactions.form.foreignHint') }}</p>
      <button class="footer-btn danger foreign-delete" @click="emit('deleted')">
        <MdiIcon name="mdiTrashCanOutline" :size="20" />
        {{ t('common.delete') }}
      </button>
    </div>

    <div v-else-if="noAccounts" class="no-accounts">
      <MdiIcon name="mdiWalletOutline" :size="40" color="var(--text-muted)" />
      <p>{{ t('transactions.form.noAccountsHint') }}</p>
      <button class="btn btn-primary" @click="goCreateAccount">{{ t('transactions.form.createAccount') }}</button>
    </div>

    <template v-else>
    <Segmented
      v-if="!lockedByReceipt"
      class="type-toggle"
      :model-value="form.type"
      :options="typeSegmentOptions"
      @update:model-value="(v) => setType(v as TransactionType)"
    />

    <div v-if="lockedByReceipt" class="receipt-lock-hint">
      <MdiIcon :name="lockedByExchange ? TRANSFER_CATEGORY_ICON : 'mdiReceiptTextOutline'" :size="14" color="var(--text-muted)" />
      <span>{{ lockHint }}</span>
    </div>

    <div class="op-header">
      <button type="button" class="op-half" :class="{ placeholder: !fromColor, locked: lockedByReceipt }" :style="fromColor ? { background: fromColor } : undefined" @click="openFromPicker">
        <span class="op-icon-bubble">
          <MdiIcon :name="fromIcon" :size="19" :color="fromColor" />
        </span>
        <span class="op-text">
          <span class="op-label">{{ fromLabel }}</span>
          <span class="op-value">{{ fromName }}</span>
        </span>
      </button>
      <button type="button" class="op-half" :class="{ placeholder: !toColor, locked: lockedByExchange }" :style="toColor ? { background: toColor } : undefined" @click="openToPicker">
        <span class="op-icon-bubble">
          <MdiIcon :name="toIcon" :size="19" :color="toColor" />
        </span>
        <span class="op-text">
          <span class="op-label">{{ toLabel }}</span>
          <span class="op-value">{{ toName }}</span>
        </span>
      </button>
    </div>

    <button v-if="canExchange && !isEdit" type="button" class="chip exchange-chip" @click="toExchange">
      <MdiIcon :name="TRANSFER_CATEGORY_ICON" :size="16" />
      {{ t('exchange.several') }}
    </button>

    <div v-if="form.type !== 'transfer' && subcategories.length" class="chip-scroller scrollbar-none">
      <button
        v-for="s in subcategories"
        :key="s.id"
        class="chip subcat-chip"
        :class="{ selected: s.id === form.subcategoryId }"
        :style="s.id === form.subcategoryId ? { background: s.color, borderColor: s.color } : undefined"
        @click="pickSubcategory(s.id)"
      >
        <MdiIcon :name="s.icon" :size="15" :color="s.id === form.subcategoryId ? 'var(--on-accent)' : s.color" />
        <span>{{ s.name }}</span>
      </button>
    </div>

    <div v-if="toCurrencyOptions.length" class="chip-scroller currency-row scrollbar-none" role="group" :aria-label="t('transactions.form.toCurrencyLabel')">
      <span class="currency-row-label">{{ t('transactions.form.toCurrencyLabel') }}</span>
      <button
        v-for="code in toCurrencyOptions"
        :key="code"
        type="button"
        class="chip currency-chip"
        :class="{ selected: code === categorySideCurrency }"
        :aria-pressed="code === categorySideCurrency"
        @click="pickToCurrency(code)"
      >
        {{ code }}
      </button>
      <button type="button" class="chip currency-chip" @click="showToCurrencyPicker = true">
        {{ t('transactions.form.otherCurrency') }}
      </button>
    </div>

    <AmountKeypad
      :key="formResetKey"
      :initial-value="dualPrimaryIsToAmount ? form.toAmount : form.amount"
      :currency="dualPrimaryIsToAmount ? (dualOtherCurrency ?? currency) : currency"
      :currency-display="primaryCurrencyDisplay"
      :label="amountTypeLabel"
      :accent-color="keypadAccent"
      :submit-disabled="!!error || saving"
      :dual="dualConfig"
      @update:model-value="setDualPrimary"
      @update:dual-value="setDualSecondary"
      @submit="submit"
    >
      <FieldRow icon="mdiNoteTextOutline" :label="t('transactions.form.noteLabel')" class="note-row">
        <input v-model="form.note" type="text" class="field-row-value" :placeholder="t('transactions.form.notePlaceholder')" :aria-label="t('transactions.form.noteLabel')" />
      </FieldRow>
    </AmountKeypad>

    <span v-if="error" class="field-error submit-error" role="alert">{{ error }}</span>
    <span v-else-if="saveError" class="field-error submit-error" role="alert">{{ saveError }}</span>

    <FieldRow tag="button" icon="mdiCalendarBlankOutline" :label="t('transactions.dateModal.title')" class="date-row" :disabled="lockedByReceipt" @click="openDatePicker">
      <span class="field-row-value">{{ form.date ? fullDateLabel(dateFromKey(form.date)) : '' }}</span>
      <template #trailing>
        <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
      </template>
    </FieldRow>

    <FieldRow tag="button" icon="mdiTagOutline" :label="t('transactions.form.tagsLabel')" class="tags-row" @click="showTagPicker = true">
      <span class="field-row-value">{{ tagsSummary }}</span>
      <template #trailing>
        <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
      </template>
    </FieldRow>

    <div v-if="showRecurringInDatePopup" class="recurring-field">
      <FieldRow tag="label" icon="mdiRepeat">
        <span class="field-row-value">{{ t('transactions.form.makeRecurring') }}</span>
        <template #trailing>
          <input v-model="form.makeRecurring" type="checkbox" class="field-row-toggle" />
        </template>
      </FieldRow>
      <div v-if="form.makeRecurring" class="recurring-options">
        <RecurrencePicker v-model:frequency="form.frequency" v-model:interval="form.interval" :start="dateFromKey(form.date).getTime()" />
        <FieldRow tag="button" icon="mdiCalendarBlankOutline" :label="t('transactions.form.endDateLabel')" @click="showEndDatePicker = true">
          <span class="field-row-value" :class="{ muted: !form.endDate }">
            {{ form.endDate ? fullDateLabel(dateFromKey(form.endDate)) : t('recurring.form.noEndDate') }}
          </span>
          <template #trailing>
            <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
          </template>
        </FieldRow>
        <span class="hint">{{ t('transactions.form.recurringHint') }}</span>
      </div>
    </div>

    <div v-if="isEdit" class="footer-actions">
      <button class="footer-btn danger" @click="emit('deleted')">
        <MdiIcon name="mdiTrashCanOutline" :size="20" />
        {{ t('common.delete') }}
      </button>
      <template v-if="!disableAddToReceipt">
        <!-- Already in a receipt — the same action that used to live as a text
             link in .receipt-lock-hint above; this is now the one place to
             trigger it. Not in one — the opposite: offer to start a new
             receipt, or with a transfer a new exchange (see App.vue's
             handleAddToReceiptRequest, handleToExchangeRequest). -->
        <button v-if="lockedByReceipt" class="footer-btn" @click="detachFromReceipt">
          <MdiIcon name="mdiLinkOff" :size="20" />
          {{ t('transactions.form.detach') }}
        </button>
        <button v-else-if="form.type !== 'transfer'" class="footer-btn" @click="emit('addToReceipt')">
          <MdiIcon name="mdiReceiptTextPlusOutline" :size="20" />
          {{ t('transactions.form.addToReceipt') }}
        </button>
        <button v-else-if="canExchange" class="footer-btn" @click="toExchange">
          <MdiIcon :name="TRANSFER_CATEGORY_ICON" :size="20" />
          {{ t('exchange.title') }}
        </button>
      </template>
      <button class="footer-btn" @click="handleDuplicate">
        <MdiIcon name="mdiContentDuplicate" :size="20" />
        {{ t('transactions.form.duplicate') }}
      </button>
    </div>
    </template>
  </Modal>

  <AccountPickerModal
    :open="showAccountPicker !== null"
    :title="showAccountPicker === 'to' ? t('transactions.form.toAccount') : t('transactions.form.account')"
    :items="showAccountPicker === 'to' ? transferDestinations : fromPickerItems"
    :selected-id="showAccountPicker === 'to' ? form.toAccountId : form.accountId"
    @close="showAccountPicker = null"
    @select="selectAccount"
  />

  <CategoryPickerModal
    :open="showCategoryPicker"
    :kind="kindForCategories"
    :categories="topCategories"
    :selected-id="form.categoryId"
    @close="showCategoryPicker = false"
    @select="selectCategory"
  />

  <TagPickerModal
    :open="showTagPicker"
    :selected-ids="form.tagIds"
    @close="showTagPicker = false"
    @update:selected-ids="(ids) => (form.tagIds = ids)"
  />

  <CurrencyPickerModal
    :open="showToCurrencyPicker"
    :selected="categorySideCurrency ?? currency"
    :title="t('transactions.form.toCurrencyPickerTitle')"
    :hint="t('transactions.form.toCurrencyPickerHint')"
    top
    @close="showToCurrencyPicker = false"
    @select="pickToCurrency"
  />

  <OperationDateModal
    :open="showDatePicker"
    :date="form.date"
    :show-recurring="showRecurringInDatePopup"
    :recurring="form.makeRecurring"
    :recurring-summary="recurringSummary"
    @close="showDatePicker = false"
    @update:date="(v) => (form.date = v)"
    @update:recurring="(v) => (form.makeRecurring = v)"
  />

  <OperationDateModal
    :open="showEndDatePicker"
    :date="form.endDate"
    :title="t('transactions.form.endDateLabel')"
    :clear-label="t('recurring.form.noEndDate')"
    @close="showEndDatePicker = false"
    @update:date="(v) => (form.endDate = v)"
  />
</template>

<style lang="scss" scoped>
.foreign-view {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  text-align: center;
  padding: 8px 4px 4px;
}

.foreign-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  width: 100%;
  margin-bottom: 12px;
}

.foreign-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.foreign-title {
  font-size: var(--fs-body);
  font-weight: 600;
}

.foreign-sub {
  font-size: var(--fs-caption);
  color: var(--text-secondary);
}

.foreign-amount {
  font-size: var(--fs-display-sm);
  font-weight: 700;
  color: var(--transfer);
}

.foreign-date {
  font-size: var(--fs-footnote);
  color: var(--text-secondary);
  margin: 6px 0 0;
}

.foreign-note {
  font-size: var(--fs-footnote);
  color: var(--text-primary);
  font-style: italic;
  margin: 6px 0 0;
}

.foreign-hint {
  margin-top: 16px;
}

.foreign-delete {
  width: 100%;
  margin-top: 12px;
}

.no-accounts {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 24px 8px 8px;
  text-align: center;
}

.no-accounts p {
  color: var(--text-secondary);
  font-size: var(--fs-body);
  margin: 0;
}

.type-toggle {
  margin-bottom: 14px;
}

.op-header {
  display: flex;
  border-radius: var(--radius-md);
  overflow: hidden;
  margin-bottom: 10px;
}

.op-half {
  flex: 1 1 50%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  border: none;
  color: var(--on-accent);
  padding: 14px;
  cursor: pointer;
  text-align: left;
}

.op-half + .op-half {
  border-left: 1px solid color-mix(in srgb, var(--on-accent) 25%, transparent);
}

.op-half.placeholder {
  background: var(--surface-2);
  color: var(--text-secondary);
}

.op-half.placeholder + .op-half.placeholder {
  border-left-color: var(--border);
}

.op-half.locked {
  cursor: default;
  opacity: 0.72;
}

.op-icon-bubble {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
}

.op-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.op-label {
  font-size: var(--fs-caption);
  opacity: 0.85;
}

.op-value {
  font-size: var(--fs-callout);
  font-weight: 700;
  max-width: 100%;
  @include lineClamp(1);
}

.op-half.placeholder .op-value {
  color: var(--text-muted);
  font-weight: 600;
}

.currency-row {
  align-items: center;
}

.currency-row-label {
  flex-shrink: 0;
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.currency-chip {
  font-weight: 600;
}

.currency-chip.selected {
  background: var(--accent);
}

.note-row {
  /* AmountKeypad's own flex column already spaces its children (gap: 14px) —
     drop FieldRow's default bottom margin so it isn't doubled up. */
  margin-bottom: 0;
}

.date-row {
  margin-top: 10px;
}

/* "Обмін кількома сумами", under the accounts of a new transfer. */
.exchange-chip {
  margin-bottom: 10px;
}

.receipt-lock-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  margin-bottom: 10px;
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.receipt-lock-hint span {
  flex: 1;
  min-width: 0;
}

.recurring-field {
  margin-bottom: 16px;
}

.recurring-options {
  margin-top: 12px;
  padding: 12px;
  background: var(--surface-2);
  border-radius: var(--radius-sm);
}

.submit-error {
  display: block;
  text-align: center;
  margin-top: 6px;
}

.footer-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}

.footer-btn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  border: none;
  background: var(--surface-2);
  color: var(--text-secondary);
  padding: 10px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-caption);
  cursor: pointer;
}

.footer-btn.danger {
  color: var(--expense);
}
</style>

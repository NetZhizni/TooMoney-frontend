<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import IconCircle from '../common/IconCircle.vue'
import FieldRow from '../common/FieldRow.vue'
import AmountEntryModal from '../common/AmountEntryModal.vue'
import AccountPickerModal from './AccountPickerModal.vue'
import OperationDateModal from './OperationDateModal.vue'
import ReceiptOperationPickerModal from './ReceiptOperationPickerModal.vue'
import TransactionFormModal from './TransactionFormModal.vue'
import CategoryFormModal from '../categories/CategoryFormModal.vue'
import CurrencyPickerModal from '../layout/CurrencyPickerModal.vue'
import { useAccountsStore } from '../../stores/accounts'
import { useAllReceiptsStore } from '../../stores/allReceipts'
import { useReceiptsStore } from '../../stores/receipts'
import { useTransactionsStore } from '../../stores/transactions'
import { useCategoriesStore } from '../../stores/categories'
import { useSettingsStore } from '../../stores/settings'
import { usePopupsStore } from '../../stores/popups'
import { compressImageToBase64 } from '../../utils/imageCompress'
import { scanReceipt, type ScannedOperation } from '../../api/receipts'
import { atomically } from '../../db/sync'
import { crossRate, resolveSnapshot, snapshotKey, type RateSnapshot } from '../../db/exchangeRates'
import { dateFromKey, dateKey, dateKeyToTimestamp, formatMoney, formatPercentDelta, formatRate, fullDateLabel } from '../../utils/format'
import { currencyLabel } from '../../utils/currencies'
import { currencyFractionDigits, markupPercent, roundToCurrency, splitCharged } from '../../utils/receiptSplit'
import { legSign, settlePayment, type LegDirection } from '../../utils/receiptPayment'
import { ICON_NAMES } from '../../utils/icons'
import { newId } from '../../utils/id'
import { duplicatePresetFrom, type TransactionDuplicatePreset } from '../../utils/transactionDuplicate'
import { t } from '../../i18n'
import type { AccountPickerItem } from '../../types/pickerItems'
import type { Account, Category, CategoryKind, Transaction } from '../../types/models'

/**
 * Редагування чека — назва магазину, рахунок оплати, дата, оплата і склад
 * операцій. Одна і та ж форма обслуговує три способи в неї потрапити (рівно
 * один з `receiptId`/`seedTransaction`/`scanFile` є змістовним на кожне
 * відкриття):
 *  - `receiptId` задано: чек уже існує — база складу читається напряму з
 *    Transaction.receiptId (мінус те, що позначено на видалення, плюс те, що
 *    щойно додано пікером).
 *  - `receiptId` відсутній, замість нього `seedTransaction`: чека як рядка
 *    fin.receipts ще не існує (відкрито через "Додати в чек" з ще НЕ
 *    згрупованої операції — див. App.vue's handleAddToReceiptRequest) —
 *    рядок чека теж створюється лише по "Зберегти".
 *  - `receiptId` відсутній, замість нього `scanFile`: фото щойно сфотканого/
 *    обраного чека — POST /api/receipts/scan (див. api/receipts.ts) розбиває
 *    його на чернеткові операції (`scanDrafts`, ще не Transaction), звірені з
 *    реальними категоріями. Кожен пункт можна відредагувати (звичайна форма
 *    операції, заздалегідь заповнена) — це лише править поля самого драфта
 *    (`onDraftEdited()`, через TransactionFormModal's `deferSave`), а не
 *    зберігає його. Лише по "Зберегти" внизу кожен драфт із категорією стає
 *    справжньою Transaction, разом з рештою складу.
 *
 * Склад — чернетка: додавання й прибирання операцій (включно з тими, що вже
 * реально прив'язані в БД), і редагування ще не збережених скан-пунктів,
 * міняють лише локальний стан (`stagedIds` / `removedIds` / `scanDrafts`) і
 * застосовуються лише по "Зберегти" (save()) — закрити попап без збереження
 * нічого не змінює.
 *
 * Рахунок/дата — не просто підпис: це єдине джерело правди для всіх
 * пов'язаних операцій, тож збереження завжди каскадно патчить КОЖНУ вже
 * реальну з них.
 *
 * Чек в іншій валюті, ніж рахунок (120.23 lei, оплачені гривневою карткою):
 * позиції лишаються в валюті чека, а "Списано з рахунку" (реальна сума з
 * виписки, або оцінка за курсом дня, поки її не введено) ділиться між ними
 * пропорційно (utils/receiptSplit.ts's splitCharged). Кожна операція
 * зберігається з обома сумами: `amount` — частка у валюті рахунку,
 * `toAmount`/`toCurrency` — її рядок чека. Курс ніде не зберігається: чек
 * тримає `total` і `chargedAmount`, курс — їх частка. Зміна "Списано" в уже
 * збереженому чеку (холд → остаточна сума) по "Зберегти" перераховує частки
 * всіх його операцій з їхніх `toAmount`.
 *
 * Оплата не лише з рахунку чека: решта, повернута на інші рахунки (хоч у
 * двох валютах), і частини, оплачені з інших рахунків (бонуси магазину,
 * друга картка) — кожна з них переказ у цьому ж чеку (див.
 * utils/receiptPayment.ts). Усі операції чека лишаються на його рахунку, тож
 * "Списано"/"Віддано" — це те, що реально пішло з нього, а витрата — це воно
 * мінус решта плюс те, що доплатили інші рахунки.
 *
 * Позиція скану без категорії більше не блокує чек: її можна віднести до
 * нової категорії (запропонованої Gemini), обрати наявну, або пропустити —
 * тоді її сума лишається "не розподіленою", а назва йде в Receipt.note
 * (див. ReceiptGroupCard.vue's "Додати операцію").
 */
const props = defineProps<{
  open: boolean
  receiptId: string | null
  seedTransaction?: Transaction | null
  scanFile?: File | null
}>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const accounts = useAccountsStore()
const allReceipts = useAllReceiptsStore()
const receipts = useReceiptsStore()
const transactions = useTransactionsStore()
const categories = useCategoriesStore()
const settings = useSettingsStore()
const popups = usePopupsStore()

const receipt = computed(() => (props.receiptId ? allReceipts.byId(props.receiptId) ?? null : null))

const merchant = ref('')
const accountId = ref('')
const dateKeyVal = ref(dateKey(Date.now()))
const showAccountPicker = ref(false)
const showDatePicker = ref(false)
const showOperationPicker = ref(false)
const saving = ref(false)
const saveError = ref('')
// Where the receipt's time of day comes from, which saving keeps whatever
// day is picked (see dateKeyToTimestamp): the saved receipt's own, the
// seeding operation's, the scan's, or the moment it was opened.
const timeOfDay = ref(Date.now())

// Draft composition — see the file doc comment above. `stagedIds` holds ids
// added this session but not yet actually linked in the DB (the seed
// transaction, plus anything picked via the operation picker); `removedIds`
// holds ids that ARE linked in the DB but marked to be unlinked on save.
// Both are empty for a not-yet-created receipt's `removedIds` (nothing to
// remove from yet) and reset every time the popup (re)opens.
const stagedIds = ref<Set<string>>(new Set())
const removedIds = ref<Set<string>>(new Set())

// ---------- Оплата: валюта чека, його сума і списане з рахунку ----------

// The receipt's own currency — '' until known (a scan still loading), then
// read through `receiptCurrency` below, which falls back to the account's.
const receiptCurrencyCode = ref('')
// TOTAL as printed, in the receipt's currency — null when not known (a
// receipt put together by hand, or a scan that couldn't read it).
const receiptTotal = ref<number | null>(null)
// What left the paying account (P), when paid in another currency: the
// bank's figure or the cash handed over, typed in (or kept from the saved
// receipt), printed on the slip by the terminal (DCC), or — until either —
// an estimate at the day's rate, which follows the receipt by itself. Paid in
// the account's own currency it's never asked for: it's the operations, and
// the other accounts' parts, added up.
type PaidSource = 'entered' | 'printed' | 'estimate'
const paidSource = ref<PaidSource>('estimate')
const enteredPaid = ref<number | null>(null)
// The scan's own DCC figure, kept to come back to if the account changes.
const printedCharged = ref<{ amount: number; currency: string } | null>(null)
// An existing receipt moved onto an account in another currency: its charge
// is only an estimate now and must be confirmed before saving.
const chargedNeedsConfirm = ref(false)
// The day's rates — for the estimate, the bank's markup, and the worth of a
// part paid in a third currency. Null while loading or when none is stored.
const rateSnapshot = ref<RateSnapshot | null>(null)
const showReceiptCurrencyPicker = ref(false)
const showTotalEntry = ref(false)
const showPaidEntry = ref(false)

// ---------- Інші рахунки в оплаті ----------
// Change handed back into another account ("Решта", out), or a part paid
// from one ("З іншого рахунку", in: store bonuses, a second card) — as many
// as there were, in any currency: a 350 lei bill, 100 $ handed over, 20 lei
// and 5 € back is two. Each is a transfer kept in this receipt next to its
// operations (see utils/receiptPayment.ts); nothing else is stored.
interface PaymentLeg {
  key: string
  direction: LegDirection
  accountId: string // '' until chosen
  amount: number | null // in that account's currency
  // What it was worth in the paying account's currency, entered — for one in
  // a third currency only, null: the day's rate's estimate.
  worth: number | null
  // The transfer behind it: already in this receipt, or picked to be.
  txId: string | null
  // Just added, its account or amount not entered yet: closing either of
  // those takes it back.
  fresh?: boolean
}
const legs = ref<PaymentLeg[]>([])
// The leg whose account / amount / worth is being entered.
const legAccountKey = ref<string | null>(null)
const legAmountKey = ref<string | null>(null)
const legWorthKey = ref<string | null>(null)

// ---------- Скан чека (props.scanFile) ----------

type Phase = 'idle' | 'loading' | 'error'
const phase = ref<Phase>('idle')
const errorMessage = ref('')

interface Draft extends ScannedOperation {
  tempId: string
  // "Пропустити": left out of the operations, its amount unallocated.
  skipped?: boolean
}
const scanDrafts = ref<Draft[]>([])

/**
 * Backend business errors carry a stable `.code` (+ optional `.data`, e.g.
 * `retrySeconds`) — see backend's util/gemini.js and services/internal/
 * receipt/scanReceipt.js. `.message` itself is English-only (server logs),
 * so it's never shown to the user; unmapped/unknown codes (an unexpected
 * 500, a Gemini failure with no dedicated copy, …) fall back to the
 * existing generic `receipts.scanFailed`.
 */
const SCAN_ERROR_MESSAGES: Partial<Record<string, (data: Record<string, unknown> | undefined) => string>> = {
  RECEIPT_IMAGE_REQUIRED: () => t('receipts.scanErrors.imageRequired'),
  RECEIPT_UNSUPPORTED_FORMAT: (data) => t('receipts.scanErrors.unsupportedFormat', { format: String(data?.mimeType ?? '') }),
  RECEIPT_IMAGE_TOO_LARGE: () => t('receipts.scanErrors.imageTooLarge'),
  RECEIPT_NO_OPERATIONS_DETECTED: () => t('receipts.scanErrors.noOperations'),
  GEMINI_RATE_LIMITED: (data) =>
    data?.retrySeconds
      ? t('receipts.scanErrors.rateLimitedIn', { seconds: String(data.retrySeconds) })
      : t('receipts.scanErrors.rateLimited'),
}

function scanErrorMessage(error: unknown): string {
  const body = (error as { response?: { data?: { code?: string; data?: Record<string, unknown> } } })?.response?.data
  const toMessage = body?.code ? SCAN_ERROR_MESSAGES[body.code] : undefined
  return toMessage ? toMessage(body?.data) : t('receipts.scanFailed')
}

// The scan in flight, if any. Each run (and each close or reopen) moves the
// sequence on and aborts the request before it: an answer that arrives after
// the sheet was closed — or reopened for another receipt, maybe an existing
// one — must never be written into it.
let scanSeq = 0
let scanAbort: AbortController | null = null

function cancelScan() {
  scanSeq++
  scanAbort?.abort()
  scanAbort = null
}

async function runScan(file: File) {
  cancelScan()
  const seq = scanSeq
  const abort = new AbortController()
  scanAbort = abort
  const isCurrent = () => seq === scanSeq && props.open
  phase.value = 'loading'
  errorMessage.value = ''
  try {
    const { base64, mimeType } = await compressImageToBase64(file)
    if (!isCurrent()) return
    const result = await scanReceipt(base64, mimeType, abort.signal)
    if (!isCurrent()) return
    scanAbort = null
    merchant.value = result.merchant ?? ''
    dateKeyVal.value = dateKey(result.date ?? Date.now())
    timeOfDay.value = result.date ?? Date.now()
    receiptCurrencyCode.value = result.currency ?? ''
    receiptTotal.value = result.total ?? null
    printedCharged.value =
      result.chargedAmount != null && result.chargedCurrency ? { amount: result.chargedAmount, currency: result.chargedCurrency } : null
    scanDrafts.value = result.operations.map((op) => ({ ...op, tempId: newId() }))
    // A receipt in another currency is best paid from an account in that
    // currency, when there is one — nothing to convert then.
    if (result.currency && accountCurrency.value !== result.currency) {
      const sameCurrency = accounts.active.find((a) => a.currency === result.currency)
      if (sameCurrency) accountId.value = sameCurrency.id
    }
    resetCharged()
    phase.value = 'idle'
  } catch (error) {
    if (!isCurrent()) return // cancelled, or overtaken by another scan
    scanAbort = null
    console.error('[receipt-scan] failed', error)
    errorMessage.value = scanErrorMessage(error)
    phase.value = 'error'
  }
}

function retryScan() {
  if (props.scanFile) void runScan(props.scanFile)
}

watch(
  () => props.open,
  (isOpen) => {
    cancelScan()
    if (!isOpen) return
    saveError.value = ''
    timeOfDay.value = props.receiptId ? (receipt.value?.date ?? Date.now()) : (props.seedTransaction?.date ?? Date.now())
    scanDrafts.value = []
    errorMessage.value = ''
    phase.value = 'idle'
    printedCharged.value = null
    chargedNeedsConfirm.value = false
    legs.value = []
    enteredPaid.value = null
    paidSource.value = 'estimate'
    if (props.receiptId) {
      merchant.value = receipt.value?.merchant ?? ''
      accountId.value = receipt.value?.accountId ?? ''
      dateKeyVal.value = dateKey(receipt.value?.date ?? Date.now())
      receiptCurrencyCode.value = receipt.value?.currency ?? ''
      receiptTotal.value = receipt.value?.total ?? null
      const rid = props.receiptId
      const linked = transactions.all.filter((t) => t.receiptId === rid && t.type === 'transfer')
      legs.value = linked.map((tx) => legFromTransfer(tx, accountId.value)).filter((leg): leg is PaymentLeg => leg !== null)
      // What left the account: the purchase, and every other account's part
      // on top of it (the change) or off it (bonuses) — as it was saved.
      const cost = receipt.value?.chargedAmount
      if (cost != null) {
        const saved = legs.value.reduce((s, leg) => s + legSign(leg.direction) * (leg.worth ?? 0), 0)
        enteredPaid.value = roundToCurrency(cost + saved, accountCurrency.value)
        paidSource.value = 'entered'
      }
      // Only one in a third currency has its worth entered; the others' is
      // their own amount, or the deal's rate — it's worked out again.
      legs.value = legs.value.map((leg) => (legNeedsWorth(leg) ? leg : { ...leg, worth: null }))
    } else if (props.seedTransaction) {
      merchant.value = ''
      accountId.value = props.seedTransaction.accountId
      dateKeyVal.value = dateKey(props.seedTransaction.date)
      receiptCurrencyCode.value = props.seedTransaction.currency
      receiptTotal.value = null
    } else {
      merchant.value = ''
      accountId.value = accounts.active[0]?.id ?? ''
      dateKeyVal.value = dateKey(Date.now())
      receiptCurrencyCode.value = ''
      receiptTotal.value = null
    }
    stagedIds.value = props.seedTransaction ? new Set([props.seedTransaction.id]) : new Set()
    removedIds.value = new Set()
    showAccountPicker.value = false
    showDatePicker.value = false
    showOperationPicker.value = false
    showReceiptCurrencyPicker.value = false
    showTotalEntry.value = false
    showPaidEntry.value = false
    legAccountKey.value = null
    legAmountKey.value = null
    legWorthKey.value = null
    editingItem.value = null
    editingDraft.value = null
    creatingCategory.value = null
    if (props.scanFile) void runScan(props.scanFile)
  },
)

const noAccounts = computed(() => accounts.active.length === 0)
function goCreateAccount() {
  emit('close')
  router.push('/accounts')
}

// ---------- Склад операцій: уніфіковане представлення ----------
// Кожен пункт — або вже реальна Transaction (kept з БД, чи staged: щойно
// підв'язана насіннєва/пікером обрана), або ще чернетковий скан-пункт, який
// стане реальною лише разом з рештою складу по save().
type ReceiptItem = { kind: 'tx'; tx: Transaction } | { kind: 'draft'; draft: Draft }

const items = computed<ReceiptItem[]>(() => {
  const rid = props.receiptId
  // A transfer in a receipt is part of its payment (see PaymentLeg above) —
  // shown in that block, not as one of its lines.
  const kept = rid ? transactions.all.filter((t) => t.receiptId === rid && t.type !== 'transfer' && !removedIds.value.has(t.id)) : []
  const added = transactions.all.filter((t) => stagedIds.value.has(t.id) && t.type !== 'transfer')
  const real: ReceiptItem[] = [...kept, ...added].map((tx) => ({ kind: 'tx', tx }))
  const drafts: ReceiptItem[] = scanDrafts.value.map((draft) => ({ kind: 'draft', draft }))
  return [...real, ...drafts]
})

// Real (already-existing) item ids, and the transfers already in the
// payment — left out of the "add an existing operation" picker below.
const pickerExcludeIds = computed(() => [
  ...items.value.flatMap((i) => (i.kind === 'tx' ? [i.tx.id] : [])),
  ...legs.value.flatMap((leg) => (leg.txId ? [leg.txId] : [])),
])

const selectedAccount = computed(() => accounts.active.find((a) => a.id === accountId.value))
const accountCurrency = computed(() => selectedAccount.value?.currency ?? '')
const accountCurrencyDisplay = computed(() => selectedAccount.value?.currencyDisplay)
const receiptCurrency = computed(() => receiptCurrencyCode.value || accountCurrency.value || settings.baseCurrency)
const isForeign = computed(() => !!selectedAccount.value && receiptCurrency.value !== accountCurrency.value)

function itemType(item: ReceiptItem): 'expense' | 'income' {
  return item.kind === 'tx' ? (item.tx.type as 'expense' | 'income') : item.draft.type
}
function itemSign(item: ReceiptItem): number {
  return itemType(item) === 'income' ? -1 : 1
}
function itemKey(item: ReceiptItem): string {
  return item.kind === 'tx' ? item.tx.id : item.draft.tempId
}
function itemNote(item: ReceiptItem): string | null {
  return item.kind === 'tx' ? item.tx.note ?? null : item.draft.note
}

/**
 * The item's line of the receipt, in the receipt's currency, signed (a
 * refund negative): a draft's own amount; an operation's amount when it's in
 * that currency, or its second amount recorded in it. `null` for an
 * operation whose price in the receipt's currency isn't known (one added from
 * the operation picker in the account's currency) — it then keeps its own
 * amount and stays out of the split.
 */
function lineOf(item: ReceiptItem): number | null {
  if (item.kind === 'draft') return itemSign(item) * item.draft.amount
  const tx = item.tx
  if (tx.currency === receiptCurrency.value) return itemSign(item) * tx.amount
  if (tx.toAmount != null && tx.toCurrency === receiptCurrency.value) return itemSign(item) * tx.toAmount
  return null
}

/** A scan line that won't become an operation (yet): skipped, or still without a category. */
function isLeftOut(item: ReceiptItem): boolean {
  return item.kind === 'draft' && (!!item.draft.skipped || !item.draft.categoryId)
}
const leftOutDrafts = computed(() => scanDrafts.value.filter((d) => d.skipped || !d.categoryId))

/** The subcategory the scan offers to create under the category a draft landed in without one ("М'ясо" under "Продукти"). */
function subcategorySuggestion(draft: Draft) {
  const suggestion = draft.suggestedCategory
  if (draft.skipped || !draft.categoryId || draft.subcategoryId || !suggestion) return null
  return suggestion.parentId === draft.categoryId ? suggestion : null
}

function categoryFor(item: ReceiptItem) {
  const subId = item.kind === 'tx' ? item.tx.subcategoryId : item.draft.subcategoryId
  const catId = item.kind === 'tx' ? item.tx.categoryId : item.draft.categoryId
  return { sub: categories.byId(subId ?? undefined), cat: categories.byId(catId ?? undefined) }
}
function itemIcon(item: ReceiptItem): string {
  const { sub, cat } = categoryFor(item)
  return sub?.icon ?? cat?.icon ?? 'mdiHelpCircleOutline'
}
function itemColor(item: ReceiptItem): string {
  const { sub, cat } = categoryFor(item)
  return sub?.color ?? cat?.color ?? '#9a9a9e'
}
function itemTitle(item: ReceiptItem): string {
  const { sub, cat } = categoryFor(item)
  return cat ? (sub ? `${cat.name} (${sub.name})` : cat.name) : t('receipts.noCategory')
}

// ---------- Розподіл: частки "Списано" між позиціями ----------

const minorUnit = (currency: string) => 10 ** -currencyFractionDigits(currency) / 2
const sum = (values: number[]) => values.reduce((s, v) => s + v, 0)

// Every known line, left-out ones included — what the receipt adds up to when
// there's no TOTAL to go by.
const listedTotal = computed(() => sum(items.value.map(lineOf).filter((line): line is number => line !== null)))

// The items sorted for the split: the lines that become operations, the
// left-out ones, and the operations with no line in the receipt's currency
// (`fixed`, their own amounts in the account's, signed).
const lineParts = computed(() => {
  const included: ReceiptItem[] = []
  const lines: number[] = []
  const excluded: number[] = []
  let fixed = 0
  for (const item of items.value) {
    const line = lineOf(item)
    if (line === null) {
      if (item.kind === 'tx') fixed += itemSign(item) * item.tx.amount
    } else if (isLeftOut(item)) {
      excluded.push(line)
    } else {
      included.push(item)
      lines.push(line)
    }
  }
  return { included, lines, excluded, fixed }
})

// ---------- Оплата: що пішло з рахунку, і що коштувала покупка ----------

function legAccount(leg: PaymentLeg) {
  return accounts.all.find((a) => a.id === leg.accountId)
}
function legCurrency(leg: PaymentLeg): string {
  return legAccount(leg)?.currency ?? receiptCurrency.value
}
/** In neither the receipt's currency nor the paying account's: its worth in the account's is the day's rate's guess, or entered. */
function legNeedsWorth(leg: PaymentLeg): boolean {
  const currency = legCurrency(leg)
  return !!leg.accountId && currency !== accountCurrency.value && currency !== receiptCurrency.value
}

/** A transfer of this receipt (or picked into it) as one of its legs: change if it leaves the paying account, a part paid if it comes into it. */
function legFromTransfer(tx: Transaction, mainId: string): PaymentLeg | null {
  if (tx.accountId === mainId && tx.toAccountId) {
    return { key: tx.id, direction: 'out', accountId: tx.toAccountId, amount: tx.toAmount ?? tx.amount, worth: tx.amount, txId: tx.id }
  }
  if (tx.toAccountId === mainId) {
    return { key: tx.id, direction: 'in', accountId: tx.accountId, amount: tx.amount, worth: tx.toAmount ?? tx.amount, txId: tx.id }
  }
  return null
}

/** A leg's worth in the paying account's currency at the day's rate. */
function estimatedWorth(leg: PaymentLeg): number | null {
  const snapshot = rateSnapshot.value
  if (!snapshot || leg.amount == null) return null
  const rate = crossRate(snapshot, legCurrency(leg), accountCurrency.value)
  return rate != null ? roundToCurrency(leg.amount * rate, accountCurrency.value) : null
}

// The day's rate, account units per receipt unit — for the estimate and the
// bank's markup.
const marketRate = computed(() =>
  isForeign.value && rateSnapshot.value ? crossRate(rateSnapshot.value, receiptCurrency.value, accountCurrency.value) : null,
)

// Legs with an account and an amount: what the payment is worked out from.
const filledLegs = computed(() => legs.value.filter((leg) => !!leg.accountId && (leg.amount ?? 0) > 0))

/** C, P and every leg's worth — see utils/receiptPayment.ts. */
const payment = computed(() =>
  settlePayment({
    accountCurrency: accountCurrency.value,
    receiptCurrency: receiptCurrency.value,
    total: receiptTotal.value ?? listedTotal.value,
    legs: filledLegs.value.map((leg) => ({
      direction: leg.direction,
      currency: legCurrency(leg),
      amount: leg.amount!,
      worth: leg.worth ?? estimatedWorth(leg),
    })),
    paid: isForeign.value && paidSource.value !== 'estimate' ? enteredPaid.value : null,
    marketRate: marketRate.value,
    cost: isForeign.value ? null : roundToCurrency(sum(lineParts.value.lines) + lineParts.value.fixed, accountCurrency.value),
  }),
)
const legWorths = computed(() => new Map(filledLegs.value.map((leg, i) => [leg.key, payment.value.worths[i]])))

// C: what the purchase cost the paying account — split between the
// operations when paid in another currency.
const chargedAmount = computed(() => (isForeign.value ? payment.value.cost : null))

// "Віддано" once there's change — cash, most likely — else "Списано з рахунку".
const hasChangeLabel = computed(() => legs.value.some((leg) => leg.direction === 'out'))
const paidLabel = computed(() => (hasChangeLabel.value ? t('receipts.given') : t('receipts.charged')))

// A leg still missing its account, its amount, or its worth (in a third
// currency, with no rate for the day): there'd be no transfer to save.
const legIncomplete = computed(() =>
  legs.value.some((leg) => !leg.accountId || !((leg.amount ?? 0) > 0) || (legNeedsWorth(leg) && (leg.worth ?? estimatedWorth(leg)) == null)),
)

function legAmountLabel(leg: PaymentLeg): string {
  if (leg.amount == null) return t('receipts.chargedUnknown')
  return formatMoney(leg.amount, legCurrency(leg), { currencyDisplay: legAccount(leg)?.currencyDisplay })
}
/** "≈ 5,11 $" next to change in the receipt's currency: its worth at the deal's own rate. */
function legDealWorth(leg: PaymentLeg): string | null {
  if (!isForeign.value || legCurrency(leg) !== receiptCurrency.value) return null
  const worth = legWorths.value.get(leg.key)
  return worth != null ? `≈ ${formatMoney(worth, accountCurrency.value, { currencyDisplay: accountCurrencyDisplay.value })}` : null
}
function legWorthValue(leg: PaymentLeg): number | null {
  return leg.worth ?? estimatedWorth(leg)
}

// "Витрата: 89,49 $" under what was handed over; paid in the account's own
// currency, what actually left it: "Списано з «Картка»: 450 ₴".
const paymentSummary = computed(() => {
  if (!filledLegs.value.length) return null
  const ac = accountCurrency.value
  const display = { currencyDisplay: accountCurrencyDisplay.value }
  if (isForeign.value) {
    const cost = payment.value.cost
    return cost != null ? t('receipts.changeExpense', { amount: formatMoney(cost, ac, display) }) : null
  }
  const paid = payment.value.paid
  return paid != null ? t('receipts.paidFromMain', { account: selectedAccount.value?.name ?? '', amount: formatMoney(paid, ac, display) }) : null
})

const legAccountLeg = computed(() => legs.value.find((leg) => leg.key === legAccountKey.value) ?? null)
const legAmountLeg = computed(() => legs.value.find((leg) => leg.key === legAmountKey.value) ?? null)
const legWorthLeg = computed(() => legs.value.find((leg) => leg.key === legWorthKey.value) ?? null)

// Any account but the paying one: that would be a transfer to itself.
const legAccountPickerItems = computed<AccountPickerItem[]>(() =>
  accounts.active.filter((a) => a.id !== accountId.value).map(toPickerItem),
)

function patchLeg(key: string, patch: Partial<PaymentLeg>) {
  legs.value = legs.value.map((leg) => (leg.key === key ? { ...leg, ...patch } : leg))
}

function addLeg(direction: LegDirection) {
  const key = newId()
  // Change most likely came back in the receipt's own currency; a part paid
  // from elsewhere could be any account, so it's asked for.
  const guess = direction === 'out' ? accounts.active.find((a) => a.id !== accountId.value && a.currency === receiptCurrency.value) : undefined
  legs.value = [...legs.value, { key, direction, accountId: guess?.id ?? '', amount: null, worth: null, txId: null, fresh: true }]
  if (guess) legAmountKey.value = key
  else legAccountKey.value = key
}

function isLinkedHere(id: string): boolean {
  const rid = props.receiptId
  return !!rid && transactions.all.some((t) => t.id === id && t.receiptId === rid)
}

function removeLeg(leg: PaymentLeg) {
  legs.value = legs.value.filter((l) => l.key !== leg.key)
  // One already in this receipt is taken out of it on save, not deleted —
  // the money still moved.
  if (leg.txId && isLinkedHere(leg.txId)) removedIds.value = new Set([...removedIds.value, leg.txId])
}

function selectLegAccount(id: string) {
  const leg = legAccountLeg.value
  if (!leg) return
  const changed = accounts.all.find((a) => a.id === id)?.currency !== legCurrency(leg)
  patchLeg(leg.key, changed ? { accountId: id, amount: null, worth: null } : { accountId: id })
  // On to its amount, if it still has none.
  if (changed || leg.amount == null) legAmountKey.value = leg.key
}
function onLegAmountEntered(value: number) {
  const leg = legAmountLeg.value
  if (!leg) return
  // An entered worth was for the old amount.
  const amount = value > 0 ? roundToCurrency(value, legCurrency(leg)) : null
  patchLeg(leg.key, { amount, worth: null, fresh: leg.fresh && amount == null })
}
// Closing a just-added leg's account or amount without one: it's not wanted.
function closeLegAccount() {
  const leg = legAccountLeg.value
  legAccountKey.value = null
  if (leg?.fresh && !leg.accountId) removeLeg(leg)
}
function closeLegAmount() {
  const leg = legAmountLeg.value
  legAmountKey.value = null
  if (leg?.fresh && leg.amount == null) removeLeg(leg)
}
function onLegWorthEntered(value: number) {
  const leg = legWorthLeg.value
  if (!leg) return
  patchLeg(leg.key, { worth: value > 0 ? roundToCurrency(value, accountCurrency.value) : null })
}

/**
 * Who gets what. Paid in another currency, with a charge to split: each
 * operation's share of it (see splitCharged), in the account's currency —
 * left-out lines and whatever TOTAL has beyond the lines stay unallocated.
 * Otherwise every line is its own amount, and what's unallocated is TOTAL
 * less the lines that become operations. `shareByKey` holds the account-side
 * figure of every item that becomes (or is) an operation.
 */
const allocation = computed(() => {
  const ac = accountCurrency.value
  const rc = receiptCurrency.value
  const { included, lines, excluded, fixed } = lineParts.value
  const total = receiptTotal.value ?? sum(lines) + sum(excluded)
  // Read only when there's something to split: in the account's own currency
  // the charge is itself worked out from these lines.
  const charged = isForeign.value ? chargedAmount.value : null

  if (isForeign.value && charged != null && charged > 0 && total > 0) {
    const rate = charged / total
    // An operation with no line here keeps its own amount: it's taken off
    // the charge, and its equivalent off the total at the same rate.
    const { shares, unallocated } = splitCharged(lines, total - fixed / rate, charged - fixed, ac, excluded)
    return {
      split: true,
      rate,
      shareByKey: new Map(included.map((item, i) => [itemKey(item), shares[i]])),
      allocated: roundToCurrency(sum(shares) + fixed, ac),
      unallocated: unallocated,
      unallocatedReceipt: roundToCurrency(total - sum(lines) - fixed / rate, rc),
    }
  }
  return {
    split: false,
    rate: null,
    shareByKey: new Map(included.map((item, i) => [itemKey(item), lines[i]])),
    allocated: roundToCurrency(sum(lines) + fixed, rc),
    unallocated: roundToCurrency(total - sum(lines), rc),
    unallocatedReceipt: roundToCurrency(total - sum(lines), rc),
  }
})

// TOTAL against the lines read off it (left-out ones included): a line the
// scan missed, or one it misread. Not shown while some operation's line in
// the receipt's currency isn't known.
const linesGap = computed(() => {
  if (receiptTotal.value == null || items.value.some((item) => lineOf(item) === null)) return 0
  const gap = roundToCurrency(receiptTotal.value - listedTotal.value, receiptCurrency.value)
  return Math.abs(gap) < minorUnit(receiptCurrency.value) ? 0 : gap
})

// The header's net, signed (expense negative): in the account's currency once
// split, else in the receipt's.
const itemsTotal = computed(() => -allocation.value.allocated)
const itemsTotalCurrency = computed(() => (allocation.value.split || !isForeign.value ? accountCurrency.value || receiptCurrency.value : receiptCurrency.value))

function signedLabel(item: ReceiptItem, amount: number, currency: string, currencyDisplay?: typeof accountCurrencyDisplay.value): string {
  return `${itemType(item) === 'income' ? '+' : '-'}${formatMoney(Math.abs(amount), currency, { currencyDisplay })}`
}

/** The row's amount: its share in the account's currency once split, else its line (or, failing that, its own amount). */
function rowAmount(item: ReceiptItem): string {
  const share = allocation.value.split ? allocation.value.shareByKey.get(itemKey(item)) : undefined
  if (share !== undefined) return signedLabel(item, share, accountCurrency.value, accountCurrencyDisplay.value)
  const line = lineOf(item)
  if (line !== null) {
    const currency = receiptCurrency.value
    return signedLabel(item, line, currency, currency === accountCurrency.value ? accountCurrencyDisplay.value : undefined)
  }
  const tx = (item as { tx: Transaction }).tx
  return signedLabel(item, tx.amount, tx.currency, accountCurrencyDisplay.value)
}

/** Under it, paid in another currency: the line itself for a split row, roughly its share for a left-out one. */
function rowAmountSecondary(item: ReceiptItem): string | null {
  if (!allocation.value.split) return null
  const line = lineOf(item)
  if (line === null) return null
  if (allocation.value.shareByKey.has(itemKey(item))) return formatMoney(Math.abs(line), receiptCurrency.value)
  return `≈ ${formatMoney(Math.abs(line) * allocation.value.rate!, accountCurrency.value, { currencyDisplay: accountCurrencyDisplay.value })}`
}

/** "25,26 lei ≈ 233,95 ₴" once split, else just "25,26 ₴" — an amount in the receipt's currency with its share of the charge. */
function moneyPair(receiptSide: number, accountSide?: number): string {
  const rc = receiptCurrency.value
  const a = allocation.value
  if (!a.split) return formatMoney(receiptSide, rc)
  const share = accountSide ?? receiptSide * a.rate!
  return `${formatMoney(receiptSide, rc)} ≈ ${formatMoney(share, accountCurrency.value, { currencyDisplay: accountCurrencyDisplay.value })}`
}

// What stays unallocated, as money — null when nothing does.
const unallocatedMoney = computed(() => {
  const a = allocation.value
  if (a.unallocated < minorUnit(a.split ? accountCurrency.value : receiptCurrency.value)) return null
  return moneyPair(a.unallocatedReceipt, a.split ? a.unallocated : undefined)
})

// "Розподілено 1 113,55 ₴" / "Не розподілено: 25,26 lei ≈ 233,95 ₴".
const allocationSummary = computed<{ text: string; short: boolean } | null>(() => {
  const a = allocation.value
  const ac = accountCurrency.value
  const rc = receiptCurrency.value
  const hasTotal = receiptTotal.value != null
  if (!a.split && !hasTotal && !leftOutDrafts.value.length) return null
  if (unallocatedMoney.value) return { text: t('receipts.unallocated', { amount: unallocatedMoney.value }), short: true }
  if (a.unallocated <= -minorUnit(rc)) {
    return { text: t('receipts.overAllocated', { amount: formatMoney(-a.unallocated, rc) }), short: true }
  }
  if (!a.split && !hasTotal) return null
  return { text: t('receipts.allocated', { amount: formatMoney(a.allocated, a.split ? ac : rc, { currencyDisplay: accountCurrencyDisplay.value }) }), short: false }
})

// ---------- Курс: оцінка "Списано" і націнка банку ----------

// The day's rates are read off the device (db/exchangeRates.ts) — no network.
let rateRequest = 0
watch(
  [() => props.open, dateKeyVal],
  async () => {
    const request = ++rateRequest
    rateSnapshot.value = null
    if (!props.open) return
    const snapshot = await resolveSnapshot(snapshotKey(dateFromKey(dateKeyVal.value)))
    if (request !== rateRequest) return
    rateSnapshot.value = snapshot
  },
  { immediate: true },
)

// "1 lei = 9,2618 ₴ · +1,8 % до курсу дня" — only for a real charge, an
// estimate's rate is the day's own.
const rateHint = computed(() => {
  const rate = allocation.value.rate
  if (!allocation.value.split || rate == null) return null
  const text = formatRate(rate, receiptCurrency.value, accountCurrency.value)
  if (paidSource.value === 'estimate' || marketRate.value == null) return text
  return `${text} · ${t('receipts.rateMarkup', { percent: formatPercentDelta(markupPercent(rate, marketRate.value)) })}`
})

/** Back to what's known about the charge for the current account: the slip's DCC figure if it's in that currency, else the estimate. */
function resetCharged() {
  const printed = printedCharged.value
  if (printed && printed.currency === accountCurrency.value) {
    enteredPaid.value = printed.amount
    paidSource.value = 'printed'
  } else {
    enteredPaid.value = null
    paidSource.value = 'estimate'
  }
}

function onPaidEntered(value: number) {
  chargedNeedsConfirm.value = false
  if (value > 0) {
    enteredPaid.value = roundToCurrency(value, accountCurrency.value)
    paidSource.value = 'entered'
  } else {
    resetCharged()
  }
}
function onTotalEntered(value: number) {
  receiptTotal.value = value > 0 ? roundToCurrency(value, receiptCurrency.value) : null
}
function onReceiptCurrencyPicked(code: string) {
  if (code === receiptCurrency.value) return
  receiptCurrencyCode.value = code
  resetCharged()
}

// The receipt's currency is what its lines are in: it can only be set while
// they're all still scan drafts — an existing receipt's operations already
// recorded theirs.
const canEditReceiptCurrency = computed(() => !props.receiptId && !props.seedTransaction)
// The receipt's currency and TOTAL show for a scan, for a receipt paid in
// another currency, and for one with a TOTAL to check against.
const showReceiptFields = computed(() => isForeign.value || scanDrafts.value.length > 0 || receiptTotal.value != null)

// ---------- Рахунок ----------

// Any account, in any currency, as long as every operation's line in the
// receipt's currency is known — they're then just re-split. An operation
// recorded only in the account's own currency (added from the picker to a
// receipt in another one) would have nothing to be re-split from, so then
// it's same-currency accounts only.
const canChangeAccountCurrency = computed(() => items.value.every((item) => lineOf(item) !== null))

function toPickerItem(a: Account): AccountPickerItem {
  return {
    id: a.id,
    name: a.name,
    icon: a.icon,
    color: a.color,
    currency: a.currency,
    currencyDisplay: a.currencyDisplay,
    balance: accounts.balanceOf(a),
    type: a.type,
  }
}

const accountPickerItems = computed<AccountPickerItem[]>(() => {
  const list = accounts.active.map(toPickerItem)
  const cur = selectedAccount.value?.currency
  return cur && !canChangeAccountCurrency.value ? list.filter((i) => i.currency === cur) : list
})

function selectAccount(id: string) {
  const before = accountCurrency.value
  accountId.value = id
  // A part paid from (or change into) the new paying account itself would be
  // a transfer to itself.
  for (const leg of legs.value.filter((l) => l.accountId === id)) removeLeg(leg)
  if (accountCurrency.value === before) return
  // An entered worth was in the old account's currency.
  legs.value = legs.value.map((leg) => ({ ...leg, worth: null }))
  resetCharged()
  // A saved receipt now paid from another currency: the estimate stands in
  // for the charge, but it has to be confirmed before saving.
  chargedNeedsConfirm.value = !!props.receiptId && isForeign.value
}

// ---------- Збереження ----------

// What actually becomes (or stays) an operation.
const savableCount = computed(() => items.value.filter((item) => !isLeftOut(item)).length)

const chargedMissing = computed(() => isForeign.value && !(chargedAmount.value != null && chargedAmount.value > 0))

const canSave = computed(
  () =>
    !!accountId.value &&
    !!dateKeyVal.value &&
    !saving.value &&
    (!!props.receiptId || savableCount.value > 0) &&
    !chargedMissing.value &&
    !chargedNeedsConfirm.value &&
    !legIncomplete.value &&
    !payment.value.invalid,
)

function draftName(draft: Draft): string {
  return draft.note || draft.suggestedCategory?.name || t('receipts.noCategory')
}

function save() {
  if (!canSave.value) return
  const leftOut = leftOutDrafts.value
  if (!leftOut.length) {
    void commit()
    return
  }
  // What stays unallocated overall (a line the scan missed included), or at
  // least what the left-out lines themselves come to.
  const leftOutTotal = Math.abs(sum(leftOut.map((d) => (d.type === 'income' ? -d.amount : d.amount))))
  popups.confirmDialog({
    title: t('receipts.leftOutTitle'),
    message: t('receipts.leftOutMessage', {
      names: leftOut.map(draftName).join(', '),
      amount: unallocatedMoney.value ?? moneyPair(leftOutTotal),
    }),
    confirmLabel: t('common.save'),
    onConfirm: async () => {
      popups.closeConfirm()
      await commit()
    },
  })
}

async function commit() {
  const account = accounts.active.find((a) => a.id === accountId.value)
  if (!account || saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    // The day picked, at the receipt's own time of day (see timeOfDay).
    const when = dateKeyToTimestamp(dateKeyVal.value, timeOfDay.value)
    const foreign = isForeign.value
    const rc = receiptCurrency.value
    // Read once, before any write: every write below re-runs `items`.
    const plan = items.value.map((item) => ({ item, line: lineOf(item), share: allocation.value.shareByKey.get(itemKey(item)) }))
    const split = allocation.value.split
    const leftOutNames = leftOutDrafts.value.map(draftName)
    const legPlan = filledLegs.value.map((leg) => ({ leg, currency: legCurrency(leg), worth: legWorths.value.get(leg.key) ?? null }))
    const fields = {
      merchant: merchant.value.trim() || null,
      accountId: account.id,
      date: when,
      currency: rc,
      total: receiptTotal.value,
      chargedAmount: foreign ? chargedAmount.value : null,
    }

    // One write: a save cut short (a closed tab, storage running out) leaves
    // the receipt and its operations as they were, not half moved over.
    await atomically(async () => {
      let rid = props.receiptId
      if (rid) {
        await receipts.update(rid, fields)
      } else {
        const created = await receipts.add({ ...fields, note: leftOutNames.join(', ') || null })
        rid = created.id
      }

      for (const { item, line, share } of plan) {
        if (item.kind !== 'tx') continue
        const tx = item.tx
        const base = { receiptId: rid, accountId: account.id, currency: account.currency, date: when }
        if (foreign && split && line !== null && share !== undefined) {
          // Its share of the charge, with its line of the receipt kept next to it.
          await transactions.update(tx.id, { ...base, amount: Math.abs(share), toAmount: Math.abs(line), toCurrency: rc })
        } else if (!foreign && line !== null && tx.currency !== account.currency) {
          // Was a share on an account in another currency; now paid in the
          // receipt's own, its line is its amount.
          await transactions.update(tx.id, { ...base, amount: Math.abs(line), toAmount: undefined, toCurrency: null })
        } else {
          await transactions.update(tx.id, base)
        }
      }

      for (const { item, share } of plan) {
        if (item.kind !== 'draft' || isLeftOut(item)) continue
        const draft = item.draft
        await transactions.add({
          type: draft.type,
          date: when,
          accountId: account.id,
          categoryId: draft.categoryId!,
          subcategoryId: draft.subcategoryId,
          amount: foreign && split && share !== undefined ? Math.abs(share) : draft.amount,
          currency: account.currency,
          ...(foreign ? { toAmount: draft.amount, toCurrency: rc } : {}),
          note: draft.note ?? undefined,
          receiptId: rid,
        })
      }
      // Every other account's part, as a transfer in this receipt: change out
      // of the paying account, a part paid into it. Each side in its own
      // account's currency, with a second amount only across currencies, as
      // any transfer.
      for (const { leg, currency, worth } of legPlan) {
        if (worth == null) continue
        const cross = currency !== account.currency
        const transfer =
          leg.direction === 'out'
            ? {
                accountId: account.id,
                toAccountId: leg.accountId,
                amount: worth,
                currency: account.currency,
                toAmount: cross ? leg.amount! : undefined,
                toCurrency: cross ? currency : null,
              }
            : {
                accountId: leg.accountId,
                toAccountId: account.id,
                amount: leg.amount!,
                currency,
                toAmount: cross ? worth : undefined,
                toCurrency: cross ? account.currency : null,
              }
        const fields = { type: 'transfer' as const, date: when, receiptId: rid, ...transfer }
        if (leg.txId) await transactions.update(leg.txId, fields)
        else await transactions.add({ ...fields, note: leg.direction === 'out' ? t('receipts.change') : t('receipts.payment') })
      }

      // Прибирання застосовується лише тут, по "Зберегти" — не одразу по кліку
      // на "Прибрати з чека" (див. removeItem()).
      for (const id of removedIds.value) {
        await transactions.update(id, { receiptId: null })
      }
    })
    emit('close')
  } catch (error) {
    // Nothing of it was written (see atomically): the sheet stays open with what was entered.
    console.error('[receipt] save failed', error)
    saveError.value = t('transactions.form.saveFailed', { message: (error as Error)?.message ?? String(error) })
  } finally {
    saving.value = false
  }
}

// ---------- Склад операцій: додавання/прибирання (лише чернетка — див. save()) ----------

function openOperationPicker() {
  if (!accountId.value || !dateKeyVal.value) return
  showOperationPicker.value = true
}

function onOperationsPicked(picked: string[]) {
  const rid = props.receiptId
  const dbLinkedIds = new Set(rid ? transactions.all.filter((t) => t.receiptId === rid).map((t) => t.id) : [])
  const nextStaged = new Set(stagedIds.value)
  const nextRemoved = new Set(removedIds.value)
  const nextLegs = [...legs.value]
  for (const id of picked) {
    // Уже прив'язана до цього ж чека в БД (позначена на видалення, а
    // користувач передумав і обрав її знову в пікері) — досить зняти
    // позначку, а не додатково стейджити: інакше items() показав би її двічі.
    if (dbLinkedIds.has(id)) nextRemoved.delete(id)
    const tx = transactions.all.find((t) => t.id === id)
    if (tx?.type === 'transfer') {
      // A transfer picked into the receipt is one of its payment's legs, as
      // if it had been entered there: change, or a part paid from elsewhere.
      const leg = legFromTransfer(tx, accountId.value)
      if (leg) nextLegs.push(legNeedsWorth(leg) ? leg : { ...leg, worth: null })
    } else if (!dbLinkedIds.has(id)) {
      nextStaged.add(id)
    }
  }
  stagedIds.value = nextStaged
  removedIds.value = nextRemoved
  legs.value = nextLegs
}

function removeItem(item: ReceiptItem) {
  if (item.kind === 'draft') {
    scanDrafts.value = scanDrafts.value.filter((d) => d.tempId !== item.draft.tempId)
    return
  }
  const t = item.tx
  if (stagedIds.value.has(t.id)) {
    const next = new Set(stagedIds.value)
    next.delete(t.id)
    stagedIds.value = next
  } else {
    const next = new Set(removedIds.value)
    next.add(t.id)
    removedIds.value = next
  }
}

function patchDraft(tempId: string, patch: Partial<Draft>) {
  scanDrafts.value = scanDrafts.value.map((d) => (d.tempId === tempId ? { ...d, ...patch } : d))
}
function setSkipped(draft: Draft, skipped: boolean) {
  patchDraft(draft.tempId, { skipped })
}

const editingItem = ref<Transaction | null>(null)
const editingDraft = ref<Draft | null>(null)
// "Дублювати" on a real (already-saved) item's edit form — a THIRD locally
// nested TransactionFormModal, same as editingItem/editingDraft above, rather
// than routing through the popups store's global instance: that one is
// teleported into <body> before this component's own nested modals (App.vue
// mounts it first), so it would render BEHIND this receipt editor.
const duplicatingPreset = ref<TransactionDuplicatePreset | null>(null)

function editItem(item: ReceiptItem) {
  if (item.kind === 'draft') editingDraft.value = item.draft
  else editingItem.value = item.tx
}
function closeEditItem() {
  editingItem.value = null
  editingDraft.value = null
}
// See App.vue's handleDuplicateRequest for why the reopen needs its own tick.
async function requestDuplicateItem(tx: Transaction) {
  editingItem.value = null
  await nextTick()
  duplicatingPreset.value = duplicatePresetFrom(tx)
}
function closeDuplicate() {
  duplicatingPreset.value = null
}
// Нижня вкладена форма для чернеткового пункту ніколи нічого не пише в БД
// (`defer-save`, див. TransactionFormModal.vue) — по її "Зберегти" сюди
// прилітають лише введені поля (сума — у валюті чека), якими й патчимо сам
// драфт на місці. Пункт лишається чернеткою аж до "Зберегти" самого чека.
function onDraftEdited(fields: { type: 'expense' | 'income'; note: string | null; amount: number; categoryId: string; subcategoryId: string | null }) {
  const tempId = editingDraft.value?.tempId
  if (!tempId) return
  patchDraft(tempId, { ...fields, skipped: false })
  editingDraft.value = null
}

// ---------- Нова категорія для позиції без категорії ----------

const creatingCategory = ref<{ draftId: string; name: string; parentId: string | null; kind: CategoryKind; icon?: string } | null>(null)

/**
 * The icon the picker's own search finds first for `name` (all 21
 * languages' concept words — "Посуд" finds a pot) — always an MDI icon, so it
 * always exists. Loaded lazily, like the picker does it; tries the name's
 * words one by one, longest first, if the whole name finds nothing.
 */
async function guessIcon(name: string): Promise<string | undefined> {
  try {
    const { createIconSearch } = await import('../../icons/searchIndex')
    const search = createIconSearch(ICON_NAMES, null)
    const words = name.split(/\s+/).filter((w) => w.length > 2).sort((a, b) => b.length - a.length)
    for (const query of [name, ...words]) {
      const found = search(query, 1)[0]
      if (found) return found
    }
  } catch (error) {
    console.warn('[receipt] icon search failed to load', error)
  }
  return undefined
}

async function createCategoryFor(draft: Draft) {
  const suggestion = draft.suggestedCategory
  if (!suggestion) return
  const icon = await guessIcon(suggestion.name)
  creatingCategory.value = { draftId: draft.tempId, name: suggestion.name, parentId: suggestion.parentId, kind: draft.type, icon }
}

// The new category goes to every draft the scan suggested it for, not just
// the one tapped (one with a subcategory of its own keeps it).
function onCategoryCreated(category: Category) {
  const source = scanDrafts.value.find((d) => d.tempId === creatingCategory.value?.draftId)
  const key = source?.suggestedCategory ? `${source.suggestedCategory.name.toLowerCase()}|${source.suggestedCategory.parentId ?? ''}` : null
  const categoryId = category.parentId ?? category.id
  const subcategoryId = category.parentId ? category.id : null
  scanDrafts.value = scanDrafts.value.map((d) => {
    const own = d.suggestedCategory ? `${d.suggestedCategory.name.toLowerCase()}|${d.suggestedCategory.parentId ?? ''}` : null
    const matches = d.tempId === source?.tempId || (key !== null && own === key && !d.subcategoryId)
    return matches ? { ...d, categoryId, subcategoryId, type: category.kind, skipped: false, suggestedCategory: null } : d
  })
  creatingCategory.value = null
}

// The nested TransactionFormModal below shows "Delete" unconditionally
// whenever it's editing something — wire it to the same confirm-then-remove
// flow App.vue uses for the global instance.
function requestDeleteItem(tx: Transaction) {
  popups.confirmDialog({
    title: t('common.deleteTransactionTitle'),
    message: t('common.deleteTransactionMessage'),
    confirmLabel: t('common.delete'),
    danger: true,
    onConfirm: async () => {
      await transactions.remove(tx.id)
      popups.closeConfirm()
      closeEditItem()
    },
  })
}
</script>

<template>
  <Modal
    :open="open"
    :title="phase === 'loading' || phase === 'error' ? t('receipts.scanTitle') : merchant.trim() || t('receipts.editTitle')"
    wide
    top
    @close="emit('close')"
  >
    <div v-if="noAccounts" class="state-block">
      <MdiIcon name="mdiWalletOutline" :size="40" color="var(--text-muted)" />
      <p>{{ t('receipts.noAccountsHint') }}</p>
      <button class="btn btn-primary" @click="goCreateAccount">{{ t('transactions.form.createAccount') }}</button>
    </div>

    <div v-else-if="phase === 'loading'" class="state-block">
      <span class="spinner" />
      <p>{{ t('receipts.scanning') }}</p>
    </div>

    <div v-else-if="phase === 'error'" class="state-block">
      <MdiIcon name="mdiAlertCircleOutline" :size="40" color="var(--expense)" />
      <p>{{ errorMessage }}</p>
      <button class="btn btn-primary" @click="retryScan">{{ t('receipts.retry') }}</button>
    </div>

    <template v-else>
      <FieldRow icon="mdiStorefrontOutline" :label="t('receipts.merchantLabel')">
        <input v-model="merchant" type="text" class="field-row-value" :placeholder="t('receipts.merchantPlaceholder')" :aria-label="t('receipts.merchantLabel')" />
      </FieldRow>

      <FieldRow
        tag="button"
        :icon="selectedAccount?.icon ?? 'mdiWalletOutline'"
        :icon-color="selectedAccount?.color"
        :label="t('receipts.payingAccount')"
        @click="showAccountPicker = true"
      >
        <span class="field-row-value">{{ selectedAccount?.name ?? t('transactions.form.chooseAccount') }}</span>
        <template #trailing>
          <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
        </template>
      </FieldRow>
      <p v-if="selectedAccount && !canChangeAccountCurrency" class="hint">
        {{ t('receipts.accountCurrencyLockedHint', { currency: selectedAccount.currency }) }}
      </p>
      <p v-else-if="selectedAccount && !isForeign" class="hint">{{ t('receipts.accountCurrencyHint') }}</p>

      <FieldRow tag="button" icon="mdiCalendarBlankOutline" :label="t('receipts.dateLabel')" @click="showDatePicker = true">
        <span class="field-row-value">{{ dateKeyVal ? fullDateLabel(dateFromKey(dateKeyVal)) : '' }}</span>
        <template #trailing>
          <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
        </template>
      </FieldRow>

      <p class="hint">{{ t('receipts.accountDateHint') }}</p>

      <section v-if="selectedAccount" class="payment">
        <h3 class="section-title">{{ t('receipts.payment') }}</h3>

        <template v-if="showReceiptFields">
          <FieldRow
            tag="button"
            icon="mdiCashMultiple"
            :label="t('receipts.receiptCurrency')"
            :disabled="!canEditReceiptCurrency"
            @click="showReceiptCurrencyPicker = true"
          >
            <span class="field-row-value">{{ currencyLabel(receiptCurrency) }}</span>
            <template v-if="canEditReceiptCurrency" #trailing>
              <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
            </template>
          </FieldRow>

          <FieldRow tag="button" icon="mdiReceiptTextOutline" :label="t('receipts.receiptTotal')" @click="showTotalEntry = true">
            <span class="field-row-value" :class="{ 'value-muted': receiptTotal == null }">
              {{ receiptTotal != null ? formatMoney(receiptTotal, receiptCurrency) : t('receipts.receiptTotalUnknown') }}
            </span>
            <template #trailing>
              <MdiIcon name="mdiCalculatorVariantOutline" :size="18" color="var(--text-muted)" />
            </template>
          </FieldRow>
        </template>

        <!-- What left the paying account — asked for only when paid in
             another currency: in its own, it's the operations, plus or minus
             the other accounts' parts below. -->
        <FieldRow
          v-if="isForeign"
          tag="button"
          :icon="selectedAccount.icon"
          :icon-color="selectedAccount.color"
          :label="paidLabel"
          @click="showPaidEntry = true"
        >
          <span class="field-row-value" :class="{ 'value-muted': payment.paid == null }">
            {{ payment.paid != null ? formatMoney(payment.paid, accountCurrency, { currencyDisplay: accountCurrencyDisplay }) : t('receipts.chargedUnknown') }}
          </span>
          <template #trailing>
            <span v-if="paidSource === 'estimate' && payment.paid != null" class="value-badge">{{ t('receipts.estimateBadge') }}</span>
            <MdiIcon name="mdiCalculatorVariantOutline" :size="18" color="var(--text-muted)" />
          </template>
        </FieldRow>

        <!-- Every other account in the payment: change handed back into it,
             or a part paid from it. -->
        <div v-for="leg in legs" :key="leg.key" class="payment-leg">
          <div class="payment-leg-fields">
            <FieldRow
              tag="button"
              :icon="legAccount(leg)?.icon ?? (leg.direction === 'out' ? 'mdiCashRefund' : 'mdiWalletPlusOutline')"
              :icon-color="legAccount(leg)?.color"
              :label="leg.direction === 'out' ? t('receipts.changeAccount') : t('receipts.sourceAccount')"
              @click="legAccountKey = leg.key"
            >
              <span class="field-row-value" :class="{ 'value-muted': !leg.accountId }">
                {{ legAccount(leg)?.name ?? t('transactions.form.chooseAccount') }}
              </span>
              <template #trailing>
                <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
              </template>
            </FieldRow>

            <FieldRow
              tag="button"
              :icon="leg.direction === 'out' ? 'mdiCashRefund' : 'mdiCashMinus'"
              :label="leg.direction === 'out' ? t('receipts.change') : t('receipts.sourceAmount')"
              :disabled="!leg.accountId"
              @click="legAmountKey = leg.key"
            >
              <span class="field-row-value" :class="{ 'value-muted': leg.amount == null }">
                {{ legAmountLabel(leg) }}<span v-if="legDealWorth(leg)" class="value-secondary">{{ legDealWorth(leg) }}</span>
              </span>
              <template #trailing>
                <MdiIcon name="mdiCalculatorVariantOutline" :size="18" color="var(--text-muted)" />
              </template>
            </FieldRow>

            <template v-if="legNeedsWorth(leg) && (leg.amount ?? 0) > 0">
              <FieldRow
                tag="button"
                icon="mdiSwapHorizontal"
                :label="t('receipts.legWorth', { currency: accountCurrency })"
                @click="legWorthKey = leg.key"
              >
                <span class="field-row-value" :class="{ 'value-muted': legWorthValue(leg) == null }">
                  {{
                    legWorthValue(leg) != null
                      ? formatMoney(legWorthValue(leg)!, accountCurrency, { currencyDisplay: accountCurrencyDisplay })
                      : t('receipts.chargedUnknown')
                  }}
                </span>
                <template #trailing>
                  <span v-if="leg.worth == null && legWorthValue(leg) != null" class="value-badge">{{ t('receipts.estimateBadge') }}</span>
                  <MdiIcon name="mdiCalculatorVariantOutline" :size="18" color="var(--text-muted)" />
                </template>
              </FieldRow>
              <p v-if="leg.worth == null" class="hint">{{ t('receipts.legWorthHint', { currency: accountCurrency }) }}</p>
            </template>
          </div>
          <button
            type="button"
            class="item-remove-btn"
            :aria-label="leg.txId && isLinkedHere(leg.txId) ? t('receipts.removeFromReceipt') : t('receipts.discard')"
            :title="leg.txId && isLinkedHere(leg.txId) ? t('receipts.removeFromReceipt') : t('receipts.discard')"
            @click="removeLeg(leg)"
          >
            <MdiIcon :name="leg.txId && isLinkedHere(leg.txId) ? 'mdiLinkOff' : 'mdiClose'" :size="15" color="var(--text-muted)" />
          </button>
        </div>

        <div class="payment-actions">
          <button type="button" class="chip" @click="addLeg('out')">
            <MdiIcon name="mdiPlus" :size="16" />
            {{ t('receipts.change') }}
          </button>
          <button type="button" class="chip" @click="addLeg('in')">
            <MdiIcon name="mdiPlus" :size="16" />
            {{ t('receipts.addSource') }}
          </button>
        </div>

        <p v-if="paymentSummary" class="hint payment-summary">{{ paymentSummary }}</p>
        <p v-if="isForeign && rateHint" class="hint">{{ rateHint }}</p>
        <p v-if="legIncomplete" class="hint hint-warning">{{ t('receipts.legIncompleteHint') }}</p>
        <p v-else-if="payment.invalid" class="hint hint-warning">{{ t('receipts.paymentInvalidHint') }}</p>
        <template v-else-if="isForeign">
          <p v-if="chargedNeedsConfirm" class="hint hint-warning">{{ t('receipts.chargedConfirmHint') }}</p>
          <p v-else-if="chargedMissing" class="hint hint-warning">{{ t('receipts.chargedMissingHint') }}</p>
          <p v-else-if="paidSource === 'estimate'" class="hint">{{ t('receipts.chargedEstimateHint') }}</p>
          <p v-else-if="paidSource === 'printed'" class="hint">{{ t('receipts.chargedPrintedHint') }}</p>
        </template>
      </section>

      <button type="button" class="add-op-row" :disabled="!accountId || !dateKeyVal" @click="openOperationPicker">
        <MdiIcon name="mdiPlus" :size="18" />
        {{ t('receipts.addOperation') }}
      </button>

      <div class="items-header">
        <span class="items-label">{{ t('receipts.operationsCount', { count: items.length }) }}</span>
        <span v-if="items.length" class="items-total" :class="{ negative: itemsTotal < 0 }">
          {{ formatMoney(itemsTotal, itemsTotalCurrency, { signed: true, currencyDisplay: itemsTotalCurrency === accountCurrency ? accountCurrencyDisplay : undefined }) }}
        </span>
      </div>

      <p v-if="!items.length" class="empty-items">{{ t('receipts.noOperations') }}</p>

      <div v-else class="items-list">
        <!-- A div with role=button, not a <button>: the per-item controls
             below are themselves <button>s, and nesting one inside another is
             invalid HTML that browsers "fix" by hoisting it out of the row.
             The key handlers are `.self` because keydown bubbles: without it,
             Enter on one of those controls would also open the item. -->
        <div
          v-for="item in items"
          :key="itemKey(item)"
          class="item-row"
          :class="{ 'item-row--skipped': item.kind === 'draft' && item.draft.skipped }"
          role="button"
          tabindex="0"
          @click="editItem(item)"
          @keydown.enter.self="editItem(item)"
          @keydown.space.self.prevent="editItem(item)"
        >
          <div class="item-main">
            <IconCircle :icon="itemIcon(item)" :color="itemColor(item)" :size="36" />
            <span class="item-text">
              <span class="item-title">{{ itemTitle(item) }}</span>
              <span v-if="itemNote(item)" class="item-note">{{ itemNote(item) }}</span>
              <span v-if="item.kind === 'draft' && item.draft.skipped" class="item-sub">{{ t('receipts.skippedLabel') }}</span>
            </span>
            <span class="item-amount-col">
              <span class="item-amount" :class="isLeftOut(item) ? 'left-out' : itemType(item)">{{ rowAmount(item) }}</span>
              <span v-if="rowAmountSecondary(item)" class="item-amount-secondary">{{ rowAmountSecondary(item) }}</span>
            </span>
            <button
              type="button"
              class="item-remove-btn"
              :aria-label="item.kind === 'draft' ? t('receipts.discard') : t('receipts.removeFromReceipt')"
              :title="item.kind === 'draft' ? t('receipts.discard') : t('receipts.removeFromReceipt')"
              @click.stop="removeItem(item)"
            >
              <MdiIcon :name="item.kind === 'draft' ? 'mdiClose' : 'mdiLinkOff'" :size="15" color="var(--text-muted)" />
            </button>
          </div>

          <div v-if="item.kind === 'draft' && item.draft.skipped" class="item-actions">
            <button type="button" class="chip action-chip" @click.stop="setSkipped(item.draft, false)">
              <MdiIcon name="mdiUndo" :size="16" />
              {{ t('receipts.unskip') }}
            </button>
          </div>
          <div v-else-if="item.kind === 'draft' && !item.draft.categoryId" class="item-actions">
            <button v-if="item.draft.suggestedCategory" type="button" class="chip action-chip action-chip--accent" @click.stop="createCategoryFor(item.draft)">
              <MdiIcon name="mdiPlus" :size="16" />
              {{ t('receipts.createCategory', { name: item.draft.suggestedCategory.name }) }}
            </button>
            <button type="button" class="chip action-chip" @click.stop="editItem(item)">
              <MdiIcon name="mdiShapeOutline" :size="16" />
              {{ t('receipts.pickCategory') }}
            </button>
            <button type="button" class="chip action-chip" @click.stop="setSkipped(item.draft, true)">
              <MdiIcon name="mdiSkipNext" :size="16" />
              {{ t('receipts.skip') }}
            </button>
          </div>
          <div v-else-if="item.kind === 'draft' && subcategorySuggestion(item.draft)" class="item-actions">
            <button type="button" class="chip action-chip action-chip--accent" @click.stop="createCategoryFor(item.draft)">
              <MdiIcon name="mdiPlus" :size="16" />
              {{ t('receipts.createCategory', { name: subcategorySuggestion(item.draft)?.name ?? '' }) }}
            </button>
          </div>
        </div>
      </div>

      <p v-if="allocationSummary" class="allocation" :class="{ 'allocation--short': allocationSummary.short }">
        {{ allocationSummary.text }}
      </p>
      <p v-if="linesGap" class="hint hint-warning">
        {{ t('receipts.linesMismatch', { amount: formatMoney(Math.abs(linesGap), receiptCurrency), total: formatMoney(receiptTotal ?? 0, receiptCurrency) }) }}
      </p>
      <p v-if="!receiptId && items.length && !savableCount" class="hint hint-warning">{{ t('receipts.nothingToSave') }}</p>

      <p v-if="saveError" class="field-error" role="alert">{{ saveError }}</p>
      <button type="button" class="btn btn-primary save-btn" :disabled="!canSave" @click="save">{{ t('common.save') }}</button>
    </template>
  </Modal>

  <AccountPickerModal
    :open="showAccountPicker"
    :title="t('receipts.payingAccount')"
    :items="accountPickerItems"
    :selected-id="accountId"
    @close="showAccountPicker = false"
    @select="selectAccount"
  />

  <OperationDateModal
    :open="showDatePicker"
    :date="dateKeyVal"
    :show-recurring="false"
    :recurring="false"
    @close="showDatePicker = false"
    @update:date="(v) => (dateKeyVal = v)"
  />

  <CurrencyPickerModal
    :open="showReceiptCurrencyPicker"
    :selected="receiptCurrency"
    :title="t('receipts.receiptCurrency')"
    top
    @close="showReceiptCurrencyPicker = false"
    @select="onReceiptCurrencyPicked"
  />

  <AmountEntryModal
    :open="showTotalEntry"
    :title="t('receipts.receiptTotal')"
    :label="t('receipts.receiptTotal')"
    :initial-value="receiptTotal ?? listedTotal"
    :currency="receiptCurrency"
    top
    @close="showTotalEntry = false"
    @confirm="onTotalEntered"
  />

  <AmountEntryModal
    :open="showPaidEntry"
    :title="paidLabel"
    :label="hasChangeLabel ? t('receipts.given') : t('receipts.chargedKeypadLabel')"
    :initial-value="payment.paid"
    :currency="accountCurrency || receiptCurrency"
    :currency-display="accountCurrencyDisplay"
    :accent-color="selectedAccount?.color"
    top
    @close="showPaidEntry = false"
    @confirm="onPaidEntered"
  />

  <!-- Before the leg's amount below: picking an account goes on to it, and
       it has to open on top. -->
  <AccountPickerModal
    :open="legAccountKey !== null"
    :title="legAccountLeg?.direction === 'in' ? t('receipts.sourceAccount') : t('receipts.changeAccount')"
    :items="legAccountPickerItems"
    :selected-id="legAccountLeg?.accountId"
    @close="closeLegAccount"
    @select="selectLegAccount"
  />

  <AmountEntryModal
    :open="legAmountKey !== null"
    :title="legAmountLeg?.direction === 'in' ? t('receipts.sourceAmount') : t('receipts.change')"
    :label="(legAmountLeg && legAccount(legAmountLeg)?.name) || ''"
    :initial-value="legAmountLeg?.amount ?? null"
    :currency="legAmountLeg ? legCurrency(legAmountLeg) : receiptCurrency"
    :currency-display="legAmountLeg ? legAccount(legAmountLeg)?.currencyDisplay : undefined"
    :accent-color="legAmountLeg ? legAccount(legAmountLeg)?.color : undefined"
    top
    @close="closeLegAmount"
    @confirm="onLegAmountEntered"
  />

  <AmountEntryModal
    :open="legWorthKey !== null"
    :title="t('receipts.legWorth', { currency: accountCurrency })"
    :label="t('receipts.legWorth', { currency: accountCurrency })"
    :initial-value="legWorthLeg ? legWorthValue(legWorthLeg) : null"
    :currency="accountCurrency || receiptCurrency"
    :currency-display="accountCurrencyDisplay"
    :accent-color="selectedAccount?.color"
    top
    @close="legWorthKey = null"
    @confirm="onLegWorthEntered"
  />

  <ReceiptOperationPickerModal
    :open="showOperationPicker"
    :account-id="accountId"
    :date-key-val="dateKeyVal"
    :exclude-ids="pickerExcludeIds"
    @close="showOperationPicker = false"
    @confirm="onOperationsPicked"
  />

  <!-- Вкладено локально (не через popups store), так само top (z-index 200)
       як і сам ReceiptEditModal — вкладеність гарантує, що кожен з них
       телепортується в <body> ПІСЛЯ (тобто поверх) цього попапу. -->
  <TransactionFormModal
    :open="editingItem !== null"
    :transaction="editingItem"
    disable-add-to-receipt
    @close="closeEditItem"
    @saved="closeEditItem"
    @duplicate-requested="editingItem && requestDuplicateItem(editingItem)"
    @deleted="editingItem && requestDeleteItem(editingItem)"
  />

  <!-- "Дублювати" on the item above — see duplicatingPreset's own comment. -->
  <TransactionFormModal
    :open="duplicatingPreset !== null"
    :preset-type="duplicatingPreset?.presetType"
    :preset-account-id="duplicatingPreset?.presetAccountId"
    :preset-to-account-id="duplicatingPreset?.presetToAccountId"
    :preset-category-id="duplicatingPreset?.presetCategoryId"
    :preset-amount="duplicatingPreset?.presetAmount"
    :preset-to-amount="duplicatingPreset?.presetToAmount"
    :preset-to-currency="duplicatingPreset?.presetToCurrency"
    :preset-note="duplicatingPreset?.presetNote"
    :preset-date="duplicatingPreset?.presetDate"
    @close="closeDuplicate"
    @saved="closeDuplicate"
  />

  <TransactionFormModal
    :open="editingDraft !== null"
    :preset-account-id="accountId"
    :preset-category-id="editingDraft?.subcategoryId ?? editingDraft?.categoryId ?? undefined"
    :preset-amount="editingDraft?.amount"
    :preset-note="editingDraft?.note ?? undefined"
    :preset-type="editingDraft?.type"
    :preset-date="dateFromKey(dateKeyVal).getTime()"
    :preset-receipt-id="receiptId"
    :draft-currency="receiptCurrency"
    defer-save
    @close="closeEditItem"
    @draft-saved="onDraftEdited"
  />

  <CategoryFormModal
    :open="creatingCategory !== null"
    :default-name="creatingCategory?.name"
    :default-icon="creatingCategory?.icon"
    :default-kind="creatingCategory?.kind"
    :default-parent-id="creatingCategory?.parentId ?? null"
    top
    @close="creatingCategory = null"
    @saved="onCategoryCreated"
  />
</template>

<style lang="scss" scoped>
.state-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 32px 8px 16px;
  text-align: center;
}

.state-block p {
  color: var(--text-secondary);
  font-size: var(--fs-body);
  margin: 0;
}

/* Global .spinner, larger here as the only content of the loading state. */
.spinner {
  width: 34px;
  height: 34px;
}

.hint {
  margin: 4px 2px 10px;
}

.hint-warning {
  color: var(--expense);
}

/* "Оплата": a titled block of the sheet, under a hairline (.sheet-section's
   look, with the tighter spacing of this form's field rows). */
.payment {
  margin: 6px 0 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.payment .hint:last-child {
  margin-bottom: 0;
}

/* One other account in the payment: its rows, and the button that takes it
   out, centred beside them. */
.payment-leg {
  display: flex;
  align-items: center;
  gap: 8px;
}

.payment-leg-fields {
  flex: 1;
  min-width: 0;
}

.payment-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 2px 0 8px;
}

.payment-summary {
  font-weight: 600;
  color: var(--text-secondary);
}

/* "≈ 5,11 $" after change in the receipt's currency. */
.value-secondary {
  margin-left: 6px;
  color: var(--text-muted);
  font-weight: 500;
}

.value-muted {
  color: var(--text-muted);
}

/* "орієнтовно" next to an estimated charge. */
.value-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: var(--fs-caption-sm);
  font-weight: 600;
}

.items-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 6px 2px 8px;
}

.items-label {
  font-size: var(--fs-caption);
  font-weight: 600;
  color: var(--text-secondary);
}

.items-total {
  font-size: var(--fs-footnote);
  font-weight: 700;
  color: var(--income);
}

.items-total.negative {
  color: var(--expense);
}

.add-op-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  border: 1px dashed var(--accent);
  border-radius: var(--radius-md);
  background: none;
  color: var(--accent);
  font-size: var(--fs-body);
  font-weight: 700;
  cursor: pointer;
  padding: 12px;
  margin-bottom: 14px;
}

.add-op-row:disabled {
  opacity: 0.4;
  cursor: default;
}

.empty-items {
  font-size: var(--fs-caption);
  color: var(--text-muted);
  text-align: center;
  padding: 10px 4px;
  margin: 0 0 10px;
}

.items-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
}

.item-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  background: var(--surface-2);
  border: none;
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  cursor: pointer;
  text-align: left;
}

.item-main {
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-row--skipped .item-main {
  opacity: 0.6;
}

.item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.item-title {
  font-size: var(--fs-body);
  font-weight: 600;
  @include lineClamp(1);
}

.item-note {
  font-size: var(--fs-caption);
  color: var(--text-muted);
  font-style: italic;
}

.item-sub {
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.item-amount-col {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}

.item-amount {
  font-size: var(--fs-body);
  font-weight: 700;
}

.item-amount.expense {
  color: var(--expense);
}
.item-amount.income {
  color: var(--income);
}
.item-amount.left-out {
  color: var(--text-muted);
}

/* Same as the global .row-amount-secondary: the other currency, under it. */
.item-amount-secondary {
  font-size: var(--fs-caption);
  font-weight: 700;
  color: var(--text-muted);
}

.item-remove-btn {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: none;
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

/* What to do with a line that has no category: lined up under the text —
   past the 36px icon (32 + 4) and the row's 10px gap. */
.item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-left: calc(32px + 4px + 10px);
}

/* Chips one fill step up from the row they sit in. */
.action-chip {
  background: var(--surface);
}

.action-chip--accent {
  color: var(--accent);
  border-color: var(--accent-line);
}

.allocation {
  margin: 0 2px 6px;
  font-size: var(--fs-footnote);
  font-weight: 600;
  color: var(--text-secondary);
}

.allocation--short {
  color: var(--expense);
}

.save-btn {
  width: 100%;
  margin-top: 6px;
}
</style>

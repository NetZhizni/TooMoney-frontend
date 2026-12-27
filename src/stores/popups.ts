import { defineStore } from 'pinia'
import { reactive, shallowRef } from 'vue'
import type { ExchangeStart } from '../utils/exchange'
import type { Transaction, TransactionType } from '../types/models'

/**
 * Central state for the popups that are genuinely shared across multiple
 * pages — today, primarily "create/edit a transaction" (reachable from
 * Accounts, Categories and Operations) and the generic confirm
 * dialog (used by every "delete this" flow). Each is mounted exactly once,
 * permanently, in App.vue — driven entirely by this store's state instead of
 * a per-page `v-if` — so opening it from any page reuses the same Modal
 * instance and its `<Transition>` plays correctly on every open/close (see
 * Modal.vue's `open` prop).
 *
 * Popups that only ever have one caller (account/category forms & detail
 * sheets, filters, pickers, settings, …) stay local to that caller — they
 * get the same `open`-prop fix, just without the extra indirection of going
 * through this store.
 */
export const usePopupsStore = defineStore('popups', () => {
  const transactionForm = reactive<{
    open: boolean
    transaction: Transaction | null
    presetAccountId?: string
    presetToAccountId?: string
    presetCategoryId?: string
    // "Дублювати" (see TransactionFormModal.vue's duplicateRequested) reopens
    // this same form as a fresh, unsaved operation prefilled from the one
    // being duplicated — these carry that starting amount/note/type/date
    // through, same as `transaction` does for a genuine edit.
    presetAmount?: number
    presetToAmount?: number
    presetToCurrency?: string // see TransactionDuplicatePreset.presetToCurrency
    presetNote?: string
    presetType?: TransactionType
    presetDate?: number
    // Booking a due occurrence of a recurring template — see
    // TransactionFormModal.vue's `occurrence` prop.
    presetTagIds?: string[]
    // "Додати операцію" on a receipt that's still short of its total (see
    // ReceiptGroupCard.vue): the new operation joins that receipt.
    presetReceiptId?: string | null
    occurrence?: { templateId: string; date: number } | null
  }>({
    open: false,
    transaction: null,
    presetAccountId: undefined,
    presetToAccountId: undefined,
    presetCategoryId: undefined,
    presetAmount: undefined,
    presetToAmount: undefined,
    presetToCurrency: undefined,
    presetNote: undefined,
    presetType: undefined,
    presetDate: undefined,
    presetTagIds: undefined,
    presetReceiptId: null,
    occurrence: null,
  })

  function openTransactionForm(
    opts: {
      transaction?: Transaction | null
      presetAccountId?: string
      presetToAccountId?: string
      presetCategoryId?: string
      presetAmount?: number
      presetToAmount?: number
      presetToCurrency?: string
      presetNote?: string
      presetType?: TransactionType
      presetDate?: number
      presetTagIds?: string[]
      presetReceiptId?: string | null
      occurrence?: { templateId: string; date: number } | null
    } = {},
  ) {
    transactionForm.transaction = opts.transaction ?? null
    transactionForm.presetAccountId = opts.presetAccountId
    transactionForm.presetToAccountId = opts.presetToAccountId
    transactionForm.presetCategoryId = opts.presetCategoryId
    transactionForm.presetAmount = opts.presetAmount
    transactionForm.presetToAmount = opts.presetToAmount
    transactionForm.presetToCurrency = opts.presetToCurrency
    transactionForm.presetNote = opts.presetNote
    transactionForm.presetType = opts.presetType
    transactionForm.presetDate = opts.presetDate
    transactionForm.presetTagIds = opts.presetTagIds
    transactionForm.presetReceiptId = opts.presetReceiptId ?? null
    transactionForm.occurrence = opts.occurrence ?? null
    transactionForm.open = true
  }
  function closeTransactionForm() {
    transactionForm.open = false
  }

  // The operation the form saved last, for OperationsDataView.vue to scroll
  // to and flash (or offer to go to, when it is dated outside the period on
  // screen). `seq` changes on every save, so saving the same operation again
  // fires watchers again.
  const lastSaved = shallowRef<{ id: string; date: number; seq: number } | null>(null)
  let savedSeq = 0
  function markSaved(id: string, date: number) {
    lastSaved.value = { id, date, seq: ++savedSeq }
  }

  // A search result tapped (see SearchModal.vue): the operation for
  // OperationsDataView.vue to go to, scroll to and flash. The page takes it
  // (takeRevealRequest), so it is acted on once, also when the page mounts
  // only after the request (search opened on another page). A new object
  // every time, so showing the same operation again fires watchers again.
  const revealRequest = shallowRef<{ id: string } | null>(null)
  function revealTransaction(id: string) {
    revealRequest.value = { id }
  }
  function takeRevealRequest(): { id: string } | null {
    const request = revealRequest.value
    revealRequest.value = null
    return request
  }

  // "Редагувати чек" — тепер це й "Фото чека" (скан + перегляд розпізнаного),
  // об'єднані в один ReceiptEditModal.vue: рахунок/дата/склад операцій
  // виглядають і поводяться однаково незалежно від того, як сюди потрапили.
  // Driven from here (rather than staying local to OperationsDataView.vue, as
  // it started out) because TransactionFormModal's own "Додати в чек" button
  // (see App.vue's handleAddToReceiptRequest) needs to open it from wherever
  // the transaction form happened to be opened from (Accounts, Categories,
  // Operations), not just the Operations page. Exactly one of
  // `receiptId`/`seedTransaction`/`scanFile` is meaningful per open — see
  // ReceiptEditModal.vue's own three-mode doc comment.
  const receiptEdit = reactive<{
    open: boolean
    receiptId: string | null
    seedTransaction: Transaction | null
    scanFile: File | null
  }>({
    open: false,
    receiptId: null,
    seedTransaction: null,
    scanFile: null,
  })

  function openReceiptEdit(opts: { receiptId?: string | null; seedTransaction?: Transaction | null; scanFile?: File | null } = {}) {
    receiptEdit.receiptId = opts.receiptId ?? null
    receiptEdit.seedTransaction = opts.seedTransaction ?? null
    receiptEdit.scanFile = opts.scanFile ?? null
    receiptEdit.open = true
  }
  function closeReceiptEdit() {
    receiptEdit.open = false
  }

  // "Фото чека" from any page's "⋯" menu (PageFab.vue) or the installed app's
  // shortcut, when the photo needs a popup of its own: the camera, or a place
  // to paste into. The photo then opens receiptEdit above.
  const receiptCapture = reactive<{ open: boolean; source: 'camera' | 'clipboard'; nothingToPaste: boolean }>({
    open: false,
    source: 'camera',
    nothingToPaste: false,
  })

  /** `nothingToPaste`: the clipboard was read and holds no image, which the popup says at once. */
  function openReceiptCapture(source: 'camera' | 'clipboard', { nothingToPaste = false } = {}) {
    receiptCapture.source = source
    receiptCapture.nothingToPaste = nothingToPaste
    receiptCapture.open = true
  }
  function closeReceiptCapture() {
    receiptCapture.open = false
  }

  // "Обмін" — ExchangeModal.vue: a saved one (`receiptId`, the Receipt row its
  // transfers are grouped by), or a new one, `start` being the transfer it
  // was begun from. Here for the same reason as receiptEdit above.
  const exchange = reactive<{ open: boolean; receiptId: string | null; start: ExchangeStart | null }>({
    open: false,
    receiptId: null,
    start: null,
  })

  function openExchange(opts: { receiptId?: string | null; start?: ExchangeStart | null } = {}) {
    exchange.receiptId = opts.receiptId ?? null
    exchange.start = opts.start ?? null
    exchange.open = true
  }
  function closeExchange() {
    exchange.open = false
  }

  const confirm = reactive<{
    open: boolean
    title: string
    message: string
    confirmLabel?: string
    danger?: boolean
    onConfirm: (() => void | Promise<void>) | null
    secondaryLabel?: string
    onSecondary: (() => void) | null
    // While onConfirm runs (see runConfirm): the buttons are disabled and the
    // dialog can't be dismissed, so a second tap can't start it again.
    busy: boolean
    // What onConfirm threw, shown in the dialog.
    error: string
  }>({
    open: false,
    title: '',
    message: '',
    confirmLabel: undefined,
    danger: false,
    onConfirm: null,
    secondaryLabel: undefined,
    onSecondary: null,
    busy: false,
    error: '',
  })

  // Bumped by every dialog opened, so a run that outlasts its own dialog
  // (one that closes it first, then works) leaves the next one alone.
  let confirmSession = 0

  function startConfirmSession() {
    confirmSession++
    confirm.busy = false
    confirm.error = ''
  }

  /**
   * The confirm button: runs onConfirm once — a second tap (or the same
   * action fired twice by a slow phone) while it's still running is ignored,
   * since running an import or a merge twice duplicates everything it adds.
   * What it throws is shown in the dialog rather than lost as an unhandled
   * rejection.
   */
  async function runConfirm(): Promise<void> {
    const action = confirm.onConfirm
    if (confirm.busy || !action) return
    const session = confirmSession
    confirm.busy = true
    confirm.error = ''
    try {
      await action()
    } catch (error) {
      console.error('[confirm] action failed', error)
      if (session === confirmSession) confirm.error = (error as Error)?.message || String(error)
    } finally {
      if (session === confirmSession) confirm.busy = false
    }
  }

  /** Opens the shared confirm dialog; `onConfirm` runs on accept and is responsible for closing it (via closeConfirm) once done. */
  function confirmDialog(opts: {
    title: string
    message: string
    confirmLabel?: string
    danger?: boolean
    onConfirm: () => void | Promise<void>
  }) {
    confirm.title = opts.title
    confirm.message = opts.message
    confirm.confirmLabel = opts.confirmLabel
    confirm.danger = opts.danger ?? false
    confirm.onConfirm = opts.onConfirm
    confirm.secondaryLabel = undefined
    confirm.onSecondary = null
    startConfirmSession()
    confirm.open = true
  }

  /**
   * The same dialog offering up to two ways forward instead of one — the
   * first action on the confirm button, the second next to it — or, with
   * none that apply, just Cancel under the explanation. Each action closes
   * the dialog before it runs. Used where the obvious action isn't allowed
   * (deleting an account or category that has operations) to offer the ones
   * that are instead.
   */
  function choiceDialog(opts: { title: string; message: string; actions: { label: string; run: () => void }[] }) {
    const [primary, secondary] = opts.actions
    const closeThen = (run: () => void) => () => {
      closeConfirm()
      run()
    }
    confirm.title = opts.title
    confirm.message = opts.message
    confirm.confirmLabel = primary?.label
    confirm.danger = false
    confirm.onConfirm = primary ? closeThen(primary.run) : null
    confirm.secondaryLabel = secondary?.label
    confirm.onSecondary = secondary ? closeThen(secondary.run) : null
    startConfirmSession()
    confirm.open = true
  }
  function closeConfirm() {
    confirm.open = false
  }
  /** Cancel, Esc, the backdrop — not while onConfirm is still running (see runConfirm). */
  function dismissConfirm() {
    if (confirm.busy) return
    closeConfirm()
  }

  return {
    transactionForm,
    openTransactionForm,
    closeTransactionForm,
    lastSaved,
    markSaved,
    revealRequest,
    revealTransaction,
    takeRevealRequest,
    receiptEdit,
    openReceiptEdit,
    closeReceiptEdit,
    receiptCapture,
    openReceiptCapture,
    closeReceiptCapture,
    exchange,
    openExchange,
    closeExchange,
    confirm,
    confirmDialog,
    choiceDialog,
    closeConfirm,
    dismissConfirm,
    runConfirm,
  }
})

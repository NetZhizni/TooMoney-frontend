<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import IconCircle from '../common/IconCircle.vue'
import FieldRow from '../common/FieldRow.vue'
import AmountEntryModal from '../common/AmountEntryModal.vue'
import AccountPickerModal from './AccountPickerModal.vue'
import OperationDateModal from './OperationDateModal.vue'
import { useAccountsStore } from '../../stores/accounts'
import { useAllReceiptsStore } from '../../stores/allReceipts'
import { useReceiptsStore } from '../../stores/receipts'
import { useTransactionsStore } from '../../stores/transactions'
import { usePopupsStore } from '../../stores/popups'
import { useLatestRun } from '../../composables/useLatestRun'
import { useTransactionActions } from '../../composables/useTransactionActions'
import { atomically } from '../../db/sync'
import { crossRate, resolveSnapshot, snapshotKey, type RateSnapshot } from '../../db/exchangeRates'
import {
  exchangeGain,
  exchangeLeg,
  exchangeOf,
  inEntryOrder,
  splitExchange,
  transferSides,
  worthIn,
  type ExchangeSplit,
  type ExchangeStart,
  type Money,
} from '../../utils/exchange'
import { dateFromKey, dateKey, dateKeyToTimestamp, formatMoney, formatPercentDelta, fullDateLabel } from '../../utils/format'
import { isValidAmount, roundMoney } from '../../utils/money'
import { haptic } from '../../utils/haptics'
import { newId } from '../../utils/id'
import { t } from '../../i18n'
import type { AccountPickerItem } from '../../types/pickerItems'

/**
 * "Обмін" — a currency exchange settled in several amounts: 500 $ and
 * 3000 ₴ in cash and 1000 ₴ off a card for 550 €. What was given and what
 * was received are entered as they were handed over; the single amount on
 * one side is divided between the several on the other at the day's rate (a
 * share can be corrected), and each of those is saved as a transfer, all in
 * one group (see utils/exchange.ts). Either side can have several amounts,
 * not both: a transfer only has two accounts, so with several on each side
 * nobody could say which went for which.
 *
 * Opened for a saved exchange (`receiptId`), whose transfers it edits, or
 * for a new one begun from a transfer (`start`). Nothing is written before
 * "Зберегти".
 */
const props = defineProps<{ open: boolean; receiptId: string | null; start: ExchangeStart | null }>()
const emit = defineEmits<{ close: [] }>()

const accounts = useAccountsStore()
const allReceipts = useAllReceiptsStore()
const receipts = useReceiptsStore()
const transactions = useTransactionsStore()
const popups = usePopupsStore()
const transactionActions = useTransactionActions()

type Side = 'given' | 'received'

/** One amount handed over or received. */
interface Row {
  key: string
  accountId: string // '' until chosen
  amount: number | null // in that account's currency
  // As a leg of the exchange: its share as corrected by hand, and the saved
  // deal's own rate (see SplitLeg), which divides a changed total the way
  // the deal did instead of at the day's rate.
  entered: number | null
  rate: number | null
  // The transfer behind it, when it's already saved.
  txId: string | null
  // Just added: closing its account or its amount without one takes it back.
  fresh?: boolean
}

const name = ref('')
const dateKeyVal = ref(dateKey(Date.now()))
// The time of day saving keeps, whatever day is picked (see dateKeyToTimestamp).
const timeOfDay = ref(Date.now())
const rows = ref<Record<Side, Row[]>>({ given: [], received: [] })
const saving = ref(false)
const saveError = ref('')
const showDatePicker = ref(false)
// The row whose account / amount / share is being entered.
const accountKey = ref<string | null>(null)
const amountKey = ref<string | null>(null)
const shareKey = ref<string | null>(null)

function row(overrides: Partial<Row> = {}): Row {
  return { key: newId(), accountId: '', amount: null, entered: null, rate: null, txId: null, ...overrides }
}

/** The transfers of the saved exchange. */
function savedTransfers() {
  const rid = props.receiptId
  if (!rid) return []
  return inEntryOrder(transactions.all.filter((tx) => tx.receiptId === rid))
}

function loadSaved() {
  const saved = savedTransfers()
  const receipt = props.receiptId ? allReceipts.byId(props.receiptId) : undefined
  const shape = exchangeOf(receipt, saved)
  if (!shape) return
  name.value = receipt?.merchant ?? ''
  timeOfDay.value = receipt?.date ?? saved[0].date
  const legRows = saved.map((tx) => {
    const { accountId, amount, share } = exchangeLeg(tx, shape.direction)
    return row({ accountId, amount, rate: amount > 0 ? share / amount : null, txId: tx.id })
  })
  const total = saved.reduce((sum, tx) => sum + exchangeLeg(tx, shape.direction).share, 0)
  const shared = [row({ accountId: shape.sharedId, amount: roundMoney(total, currencyOf(shape.sharedId)) })]
  rows.value = shape.direction === 'in' ? { given: legRows, received: shared } : { given: shared, received: legRows }
}

function loadStart(start: ExchangeStart | null) {
  timeOfDay.value = start?.date ?? Date.now()
  // Only the owner's own accounts: a transfer to another family member is no exchange.
  const own = (id: string | undefined) => (id && accounts.all.some((a) => a.id === id) ? id : '')
  rows.value = {
    given: [row({ accountId: own(start?.accountId), amount: start?.amount ?? null, txId: start?.txId ?? null })],
    received: [row({ accountId: own(start?.toAccountId), amount: start?.toAmount ?? null })],
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    name.value = ''
    saveError.value = ''
    showDatePicker.value = false
    accountKey.value = null
    amountKey.value = null
    shareKey.value = null
    rows.value = { given: [], received: [] }
    if (props.receiptId) loadSaved()
    else loadStart(props.start)
    dateKeyVal.value = dateKey(timeOfDay.value)
  },
)

// ---------- Боки обміну ----------

const SIDES: Side[] = ['given', 'received']
const other = (side: Side): Side => (side === 'given' ? 'received' : 'given')
const sideLabel = (side: Side) => (side === 'given' ? t('receipts.given') : t('exchange.received'))

// The side with several amounts has the legs; the other one's single amount
// is what they divide. One for one, what was given is the only leg.
const direction = computed(() => (rows.value.received.length > 1 ? 'out' : 'in'))
const legSide = computed<Side>(() => (direction.value === 'in' ? 'given' : 'received'))
const legs = computed(() => rows.value[legSide.value])
const shared = computed<Row | undefined>(() => rows.value[other(legSide.value)][0])

function accountOf(r: Row | null | undefined) {
  return r ? accounts.all.find((a) => a.id === r.accountId) : undefined
}
function currencyOf(accountId: string): string {
  return accounts.all.find((a) => a.id === accountId)?.currency ?? ''
}
function money(r: Row, amount = r.amount): string {
  const account = accountOf(r)
  if (!account) return '—'
  return formatMoney(amount ?? 0, account.currency, { currencyDisplay: account.currencyDisplay })
}
const sharedCurrency = computed(() => currencyOf(shared.value?.accountId ?? ''))
const sharedMoney = (amount: number) => (shared.value ? money(shared.value, amount) : '')

const filled = (r: Row) => !!accountOf(r) && r.amount != null && r.amount > 0 && isValidAmount(r.amount)
const legsFilled = computed(() => legs.value.length > 0 && legs.value.every(filled) && !!sharedCurrency.value)
const allFilled = computed(() => legsFilled.value && !!shared.value && filled(shared.value))

// ---------- Курс дня ----------

const rateSnapshot = ref<RateSnapshot | null>(null)
const ratesLoading = ref(false)
const rateGuard = useLatestRun()
watch(
  [() => props.open, dateKeyVal],
  async () => {
    const run = rateGuard.start()
    rateSnapshot.value = null
    ratesLoading.value = props.open
    if (!props.open) return
    const snapshot = await resolveSnapshot(snapshotKey(dateFromKey(dateKeyVal.value)))
    if (!rateGuard.isCurrent(run)) return
    rateSnapshot.value = snapshot
    ratesLoading.value = false
  },
  { immediate: true },
)
const marketRate = (from: string, to: string) => (rateSnapshot.value ? crossRate(rateSnapshot.value, from, to) : null)

// ---------- Поділ суми ----------

const split = computed<ExchangeSplit>(() => {
  const total = shared.value?.amount
  if (!allFilled.value || total == null) return { shares: legs.value.map(() => null), problem: null }
  return splitExchange(
    total,
    sharedCurrency.value,
    legs.value.map((leg) => {
      const currency = currencyOf(leg.accountId)
      return { currency, amount: leg.amount!, rate: leg.rate ?? marketRate(currency, sharedCurrency.value), entered: leg.entered }
    }),
  )
})
const shareOf = (r: Row) => split.value.shares[legs.value.indexOf(r)] ?? null

// Legs whose share is a matter of the rate: not the ones in the shared
// currency itself, which are worth their own amount.
const isCross = (r: Row) => currencyOf(r.accountId) !== sharedCurrency.value
const crossLegs = computed(() => legs.value.filter(isCross))
const showShares = computed(() => allFilled.value && legs.value.length > 1)
const dividedAtMarket = computed(() => showShares.value && split.value.problem === null && crossLegs.value.length > 1 && crossLegs.value.some((leg) => leg.entered == null && leg.rate == null))

// "За курсом дня: 3 412,63 € · −0,4 % до курсу дня" — what the several
// amounts come to in the single one's currency, and how the deal compares.
const marketHint = computed(() => {
  if (!legsFilled.value || !crossLegs.value.length) return null
  const moneyOf = (r: Row): Money => ({ amount: r.amount ?? 0, currency: currencyOf(r.accountId) })
  const worth = worthIn(legs.value.map(moneyOf), sharedCurrency.value, marketRate)
  if (worth == null) return null
  const text = t('exchange.atMarket', { amount: sharedMoney(worth) })
  const gain = allFilled.value
    ? exchangeGain(rows.value.given.map(moneyOf), rows.value.received.map(moneyOf), sharedCurrency.value, marketRate)
    : null
  return gain == null ? text : `${text} · ${t('receipts.rateMarkup', { percent: formatPercentDelta(gain) })}`
})

const problemHint = computed(() => {
  if (split.value.problem === 'mismatch') return t('exchange.mismatchHint', { amount: sharedMoney(shared.value?.amount ?? 0) })
  return split.value.problem === 'noRate' && !ratesLoading.value ? t('exchange.noRateHint') : null
})

// ---------- Введення ----------

const findRow = (key: string | null) => [...rows.value.given, ...rows.value.received].find((r) => r.key === key) ?? null
const accountRow = computed(() => findRow(accountKey.value))
const amountRow = computed(() => findRow(amountKey.value))
const shareRow = computed(() => findRow(shareKey.value))
const sideOf = (r: Row | null): Side => (r && rows.value.received.some((x) => x.key === r.key) ? 'received' : 'given')

function patchRows(patch: (r: Row, side: Side) => Partial<Row> | null) {
  const apply = (side: Side) =>
    rows.value[side].map((r) => {
      const change = patch(r, side)
      return change ? { ...r, ...change } : r
    })
  rows.value = { given: apply('given'), received: apply('received') }
}
const patchRow = (key: string, change: Partial<Row>) => patchRows((r) => (r.key === key ? change : null))

/** Only one side can have several amounts. */
const canAdd = (side: Side) => rows.value[other(side)].length === 1

function addRow(side: Side) {
  const added = row({ fresh: true })
  rows.value = { ...rows.value, [side]: [...rows.value[side], added] }
  accountKey.value = added.key
}

function removeRow(r: Row) {
  const side = sideOf(r)
  // A transfer already saved leaves the exchange, not the books: the money
  // moved, so its part of the single amount goes with it — the part it was
  // saved with, which it keeps, whatever has been corrected here since.
  const tx = r.txId ? transactions.all.find((x) => x.id === r.txId) : undefined
  if (tx && shared.value?.amount != null) {
    const currency = direction.value === 'in' ? (tx.toCurrency ?? tx.currency) : tx.currency
    if (currency === sharedCurrency.value) {
      const left = roundMoney(shared.value.amount - exchangeLeg(tx, direction.value).share, currency)
      patchRow(shared.value.key, { amount: left > 0 ? left : null })
    }
  }
  rows.value = { ...rows.value, [side]: rows.value[side].filter((x) => x.key !== r.key) }
  keepOneOpen()
}

/** Someone has to take what's left, or the shares couldn't add up: with every one entered, the first (but not `exceptKey`) goes back to being worked out. */
function keepOneOpen(exceptKey?: string) {
  if (!crossLegs.value.length || crossLegs.value.some((leg) => leg.entered == null)) return
  const open = crossLegs.value.find((leg) => leg.key !== exceptKey)
  if (open) patchRow(open.key, { entered: null })
}

// Any own account but those on the other side: that would be a transfer to itself.
const accountPickerItems = computed<AccountPickerItem[]>(() => {
  const taken = rows.value[other(sideOf(accountRow.value))].map((r) => r.accountId)
  return accounts.active
    .filter((a) => !taken.includes(a.id))
    .map((a) => ({
      id: a.id,
      name: a.name,
      icon: a.icon,
      color: a.color,
      currency: a.currency,
      currencyDisplay: a.currencyDisplay,
      balance: accounts.balanceOf(a),
      type: a.type,
    }))
})

function selectAccount(id: string) {
  const r = accountRow.value
  if (!r) return
  const sameCurrency = currencyOf(id) === currencyOf(r.accountId)
  if (sameCurrency) {
    patchRow(r.key, { accountId: id })
  } else {
    // The amount was in the old currency, and so was every share, when it's the single amount's account.
    const isShared = r.key === shared.value?.key
    patchRows((x) => (x.key === r.key ? { accountId: id, amount: null, entered: null, rate: null } : isShared ? { entered: null, rate: null } : null))
  }
  // On to its amount, if it has none.
  if (!sameCurrency || r.amount == null) amountKey.value = r.key
}
function closeAccount() {
  const r = accountRow.value
  accountKey.value = null
  if (r?.fresh && !r.accountId) removeRow(r)
}

function onAmountEntered(value: number) {
  const r = amountRow.value
  if (!r) return
  const amount = value > 0 ? roundMoney(value, currencyOf(r.accountId)) : null
  // A corrected share was for the old amount.
  patchRow(r.key, { amount, entered: null, fresh: r.fresh && amount == null })
}
function closeAmount() {
  const r = amountRow.value
  amountKey.value = null
  if (r?.fresh && r.amount == null) removeRow(r)
}

function onShareEntered(value: number) {
  const r = shareRow.value
  if (!r) return
  patchRow(r.key, { entered: value > 0 ? roundMoney(value, sharedCurrency.value) : null })
  keepOneOpen(r.key)
}

// ---------- Збереження ----------

const canSave = computed(() => allFilled.value && !saving.value && split.value.problem === null && split.value.shares.every((share) => share != null))

async function save() {
  const target = accountOf(shared.value)
  if (!canSave.value || !target) return
  saving.value = true
  saveError.value = ''
  try {
    const when = dateKeyToTimestamp(dateKeyVal.value, timeOfDay.value)
    // Read once, before any write: a write re-runs everything computed from the stores.
    const plan = legs.value.map((leg, i) => ({
      txId: leg.txId,
      sides: transferSides(
        direction.value,
        { accountId: target.id, currency: target.currency },
        { accountId: leg.accountId, currency: currencyOf(leg.accountId), amount: leg.amount! },
        split.value.shares[i]!,
      ),
    }))
    // The transfer an exchange was begun from, when the side it was on is
    // now the single amount: the first leg without one takes it over.
    const spare = shared.value?.txId
    const heir = spare ? plan.find((leg) => !leg.txId) : undefined
    if (spare && heir) heir.txId = spare
    const kept = new Set(plan.map((leg) => leg.txId))
    const left = savedTransfers().filter((tx) => !kept.has(tx.id))
    const group = {
      merchant: name.value.trim() || null,
      accountId: target.id,
      date: when,
      currency: target.currency,
      // Counted from the transfers, never stored (see exchangeOf).
      total: null,
      chargedAmount: null,
    }

    // One write: all of it lands, or none (see atomically).
    const firstId = await atomically(async () => {
      let rid = props.receiptId
      if (rid) await receipts.update(rid, group)
      else rid = (await receipts.add(group)).id
      const ids: string[] = []
      for (const { txId, sides } of plan) {
        const fields = { type: 'transfer' as const, date: when, receiptId: rid, ...sides }
        const saved = txId ? await transactions.update(txId, fields) : await transactions.add(fields)
        if (saved) ids.push(saved.id)
      }
      for (const tx of left) await transactions.update(tx.id, { receiptId: null })
      return ids[0]
    })
    emit('close')
    haptic('success')
    if (firstId) popups.markSaved(firstId, when)
  } catch (error) {
    console.error('[exchange] save failed', error)
    saveError.value = t('transactions.form.saveFailed', { message: (error as Error)?.message ?? String(error) })
  } finally {
    saving.value = false
  }
}

function remove() {
  const ids = savedTransfers().map((tx) => tx.id)
  emit('close')
  transactionActions.removeTogether(ids, t('exchange.deleted'))
}
</script>

<template>
  <Modal :open="open" :title="name.trim() || t('exchange.title')" wide top @close="emit('close')">
    <FieldRow icon="mdiAccountOutline" :label="t('accounts.form.nameLabel')">
      <input v-model="name" type="text" class="field-row-value" :placeholder="t('exchange.namePlaceholder')" :aria-label="t('accounts.form.nameLabel')" />
    </FieldRow>
    <FieldRow tag="button" icon="mdiCalendarBlankOutline" :label="t('transactions.dateModal.title')" @click="showDatePicker = true">
      <span class="field-row-value">{{ dateKeyVal ? fullDateLabel(dateFromKey(dateKeyVal)) : '' }}</span>
      <template #trailing>
        <MdiIcon name="mdiChevronDown" :size="18" color="var(--text-muted)" />
      </template>
    </FieldRow>

    <section v-for="side in SIDES" :key="side" class="side">
      <h3 class="section-title">{{ sideLabel(side) }}</h3>
      <div class="side-rows">
        <div v-for="r in rows[side]" :key="r.key" class="leg">
          <div class="leg-main">
            <button type="button" class="leg-btn leg-account" @click="accountKey = r.key">
              <IconCircle :icon="accountOf(r)?.icon ?? 'mdiWalletOutline'" :color="accountOf(r)?.color ?? ''" :muted="!accountOf(r)" :size="36" square />
              <span class="leg-name" :class="{ 'value-muted': !accountOf(r) }">{{ accountOf(r)?.name ?? t('transactions.form.chooseAccount') }}</span>
            </button>
            <button type="button" class="leg-btn leg-amount" :class="{ 'value-muted': !r.amount }" :disabled="!accountOf(r)" @click="amountKey = r.key">
              {{ money(r) }}
            </button>
            <button
              v-if="rows[side].length > 1"
              type="button"
              class="leg-btn leg-remove"
              :aria-label="r.txId ? t('exchange.remove') : t('receipts.discard')"
              :title="r.txId ? t('exchange.remove') : t('receipts.discard')"
              @click="removeRow(r)"
            >
              <MdiIcon :name="r.txId ? 'mdiLinkOff' : 'mdiClose'" :size="16" color="var(--text-muted)" />
            </button>
          </div>
          <button
            v-if="side === legSide && showShares && isCross(r)"
            type="button"
            class="leg-btn leg-share"
            :disabled="crossLegs.length < 2"
            @click="shareKey = r.key"
          >
            <span>{{ t('exchange.share', { currency: sharedCurrency }) }}</span>
            <span class="leg-share-amount">{{ shareOf(r) != null ? sharedMoney(shareOf(r)!) : '—' }}</span>
            <MdiIcon v-if="crossLegs.length > 1" name="mdiPencilOutline" :size="16" color="var(--text-muted)" />
          </button>
        </div>
      </div>
      <button v-if="canAdd(side)" type="button" class="chip add-chip" @click="addRow(side)">
        <MdiIcon name="mdiPlus" :size="16" />
        {{ t('exchange.addAmount') }}
      </button>
      <p v-else class="hint">{{ t('exchange.oneSideHint') }}</p>
    </section>

    <div v-if="marketHint || dividedAtMarket || problemHint" class="summary">
      <p v-if="marketHint" class="hint market-hint">{{ marketHint }}</p>
      <p v-if="dividedAtMarket" class="hint">{{ t('exchange.sharesHint') }}</p>
      <p v-if="problemHint" class="field-error" role="alert">{{ problemHint }}</p>
    </div>

    <p v-if="saveError" class="field-error" role="alert">{{ saveError }}</p>
    <button type="button" class="btn btn-primary btn-block save-btn" :disabled="!canSave" @click="save">{{ t('common.save') }}</button>
    <div v-if="receiptId" class="danger-zone">
      <button type="button" class="btn btn-danger" @click="remove">{{ t('common.delete') }}</button>
    </div>
  </Modal>

  <OperationDateModal
    :open="showDatePicker"
    :date="dateKeyVal"
    :show-recurring="false"
    :recurring="false"
    @close="showDatePicker = false"
    @update:date="(v) => (dateKeyVal = v)"
  />

  <!-- Before the amount below: picking an account goes on to it, and it has to open on top. -->
  <AccountPickerModal
    :open="accountKey !== null"
    :title="sideLabel(sideOf(accountRow))"
    :items="accountPickerItems"
    :selected-id="accountRow?.accountId"
    @close="closeAccount"
    @select="selectAccount"
  />

  <AmountEntryModal
    :open="amountKey !== null"
    :title="sideLabel(sideOf(amountRow))"
    :label="accountOf(amountRow)?.name ?? ''"
    :initial-value="amountRow?.amount ?? null"
    :currency="accountOf(amountRow)?.currency ?? sharedCurrency"
    :currency-display="accountOf(amountRow)?.currencyDisplay"
    :accent-color="accountOf(amountRow)?.color"
    top
    @close="closeAmount"
    @confirm="onAmountEntered"
  />

  <AmountEntryModal
    :open="shareKey !== null"
    :title="t('exchange.share', { currency: sharedCurrency })"
    :label="shareRow ? `${accountOf(shareRow)?.name ?? ''} · ${money(shareRow)}` : ''"
    :initial-value="shareRow ? shareOf(shareRow) : null"
    :currency="sharedCurrency"
    :currency-display="accountOf(shared)?.currencyDisplay"
    :accent-color="accountOf(shared)?.color"
    top
    @close="shareKey = null"
    @confirm="onShareEntered"
  />
</template>

<style lang="scss" scoped>
.side {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.side-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* One amount: its account and the sum on a line, and under them the part of
   the other side's amount it stands for. */
.leg {
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  padding: 4px 10px;
}

.leg-main {
  display: flex;
  align-items: center;
  gap: 10px;
}

.leg-btn {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.leg-btn:disabled {
  cursor: default;
}

.leg-account {
  flex: 1;
  min-width: 0;
  gap: 10px;
}

.leg-name {
  min-width: 0;
  font-size: var(--fs-body);
  font-weight: 600;
  @include lineClamp(2);
}

.leg-amount {
  flex-shrink: 0;
  font-size: var(--fs-body);
  font-weight: 700;
}

.leg-remove {
  flex-shrink: 0;
  justify-content: center;
  width: 32px;
}

.leg-share {
  width: 100%;
  gap: 8px;
  border-top: 1px solid var(--border);
  font-size: var(--fs-caption);
  color: var(--text-secondary);
}

.leg-share-amount {
  margin-left: auto;
  font-size: var(--fs-footnote);
  font-weight: 700;
  color: var(--transfer);
}

.value-muted {
  color: var(--text-muted);
}

.add-chip {
  margin-top: 8px;
}

.summary {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 14px;
}

.summary .hint {
  margin: 0;
}

.market-hint {
  font-weight: 600;
  color: var(--text-secondary);
}

.save-btn {
  margin-top: 14px;
}

.danger-zone .btn {
  flex: 1;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { useTransactionsStore } from '../../stores/transactions'
import { useCategoriesStore } from '../../stores/categories'
import { useAccountsStore } from '../../stores/accounts'
import { useAllAccountsStore } from '../../stores/allAccounts'
import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON } from '../../utils/transferAnalytics'
import { isMergeable } from '../../utils/receiptMerge'
import { dateKey, formatMoney } from '../../utils/format'
import { t } from '../../i18n'
import type { Transaction } from '../../types/models'

/**
 * "Додати операцію в чек" — opened from ReceiptEditModal.vue. Candidates are
 * every OWN operation that already shares the chek's account + calendar day
 * (the same "one account, one day" invariant a scan applies uniformly to its
 * drafts) and isn't already spoken for by another real chek — same
 * eligibility rule as the "Об'єднати операції" multi-select on the Operations
 * page (see utils/receiptMerge.ts). Multi-select via checkbox, confirmed at
 * once; ReceiptEditModal decides what to do with the picked ids (attach
 * immediately for an already-existing chek, stage locally for one still being
 * created — see its own onOperationsPicked()). Transfers out of the account
 * and into it are offered too, as parts of the receipt's payment: change
 * handed back, or a part paid from another account.
 */
const props = defineProps<{ open: boolean; accountId: string; dateKeyVal: string; excludeIds: string[] }>()
const emit = defineEmits<{ close: []; confirm: [string[]] }>()

const transactions = useTransactionsStore()
const categories = useCategoriesStore()
const accounts = useAccountsStore()
const allAccounts = useAllAccountsStore()

// Every candidate below shares this same `accountId` (see the doc comment
// above) — its own Settings → "Формат валюти" override, if any, for the
// amount column.
const accountCurrencyDisplay = computed(() => accounts.all.find((a) => a.id === props.accountId)?.currencyDisplay)

const selected = ref<Set<string>>(new Set())

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    selected.value = new Set()
  },
)

const candidates = computed<Transaction[]>(() =>
  transactions.all.filter(
    (tx) =>
      (tx.accountId === props.accountId || (tx.type === 'transfer' && tx.toAccountId === props.accountId)) &&
      dateKey(tx.date) === props.dateKeyVal &&
      !props.excludeIds.includes(tx.id) &&
      isMergeable(transactions.all, tx),
  ),
)

function toggle(tx: Transaction) {
  const next = new Set(selected.value)
  if (next.has(tx.id)) next.delete(tx.id)
  else next.add(tx.id)
  selected.value = next
}

/** The other account of a transfer: where the change went, or where a part was paid from. */
function counterpart(tx: Transaction) {
  return allAccounts.byId(tx.accountId === props.accountId ? tx.toAccountId : tx.accountId)
}
const isIncoming = (tx: Transaction) => tx.type === 'transfer' && tx.accountId !== props.accountId

// A transfer shows its other account, as the operations list does.
function itemIcon(tx: Transaction): string {
  if (tx.type === 'transfer') return counterpart(tx)?.icon ?? TRANSFER_CATEGORY_ICON
  const sub = categories.byId(tx.subcategoryId ?? undefined)
  const cat = categories.byId(tx.categoryId ?? undefined)
  return sub?.icon ?? cat?.icon ?? 'mdiHelpCircleOutline'
}
function itemColor(tx: Transaction): string {
  if (tx.type === 'transfer') return counterpart(tx)?.color ?? TRANSFER_CATEGORY_COLOR
  const sub = categories.byId(tx.subcategoryId ?? undefined)
  const cat = categories.byId(tx.categoryId ?? undefined)
  return sub?.color ?? cat?.color ?? '#9a9a9e'
}
function itemTitle(tx: Transaction): string {
  if (tx.type === 'transfer') return counterpart(tx)?.name ?? '—'
  const sub = categories.byId(tx.subcategoryId ?? undefined)
  const cat = categories.byId(tx.categoryId ?? undefined)
  return cat ? (sub ? `${cat.name} (${sub.name})` : cat.name) : '—'
}

function confirm() {
  if (!selected.value.size) return
  emit('confirm', [...selected.value])
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="t('receipts.pickerTitle')" top @close="emit('close')">
    <div v-if="!candidates.length" class="empty">
      {{ t('receipts.pickerEmpty') }}
    </div>

    <div v-else class="op-list compact-rows">
      <button v-for="tx in candidates" :key="tx.id" type="button" class="op-row" @click="toggle(tx)">
        <MdiIcon
          :name="selected.has(tx.id) ? 'mdiCheckCircle' : 'mdiCircleOutline'"
          :size="20"
          :color="selected.has(tx.id) ? 'var(--accent)' : 'var(--text-muted)'"
        />
        <IconCircle :icon="itemIcon(tx)" :color="itemColor(tx)" :size="36" />
        <span class="row-text">
          <span class="row-title">{{ itemTitle(tx) }}</span>
          <span v-if="tx.type === 'transfer'" class="row-sub">{{ t('transactions.form.typeTransfer') }}</span>
          <span v-if="tx.note" class="row-note">{{ tx.note }}</span>
        </span>
        <!-- The receipt's account's side: a part paid into it in its own currency. -->
        <span class="row-amount" :class="tx.type">
          <template v-if="isIncoming(tx)">+{{ formatMoney(tx.toAmount ?? tx.amount, tx.toCurrency ?? tx.currency, { currencyDisplay: accountCurrencyDisplay }) }}</template>
          <template v-else>{{ tx.type === 'income' ? '+' : '-' }}{{ formatMoney(tx.amount, tx.currency, { currencyDisplay: accountCurrencyDisplay }) }}</template>
        </span>
      </button>
    </div>

    <button type="button" class="btn btn-primary btn-block confirm-btn" :disabled="!selected.size" @click="confirm">
      {{ t('receipts.pickerAdd') }}{{ selected.size ? ` (${selected.size})` : '' }}
    </button>
  </Modal>
</template>

<style lang="scss" scoped>
/* Rows reuse the global row content (one size down via .compact-rows) — same
   look as the receipt lines they become. .empty and .btn-block are global. */
.op-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.op-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  background: var(--surface-2);
  border: none;
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  cursor: pointer;
  text-align: left;
  color: inherit;
}

.confirm-btn {
  margin-top: 16px;
}
</style>


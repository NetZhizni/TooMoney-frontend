<script setup lang="ts">
import { computed } from 'vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import OwnerAvatar from '../common/OwnerAvatar.vue'
import { useTagsStore } from '../../stores/tags'
import { pluralize } from '../../utils/format'
import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON } from '../../utils/transferAnalytics'
import { t } from '../../i18n'
import type { Transaction, Profile } from '../../types/models'

/**
 * Один "чек" у списку операцій (views/OperationsDataView.vue) — усі
 * транзакції, збережені з одного скану чи об'єднані вручну
 * (Transaction.receiptId), згорнуті в одну картку із загальною сумою замість
 * того, щоб займати N окремих рядків. Рендер окремого пункту всередині
 * навмисно повторює вигляд звичайного `.row` там (той самий IconCircle/
 * owner-badge/pending-badge), просто трохи компактніший — це той самий
 * список, лише вкладений.
 *
 * Обмін валют (utils/exchange.ts) — та сама картка: група з самих переказів,
 * тож замість суми витрат у заголовку стоїть сума обміну (`exchange`).
 */
const props = defineProps<{
  items: Transaction[]
  merchant: string | null
  accountName: string | null
  owner: Profile | null
  readOnly: boolean
  rowMeta: (t: Transaction) => {
    icon: string
    color: string
    square: boolean
    title: string
    subtitle: string
    amountClass: string
    owner: Profile | null
  }
  primaryAmountLabel: (t: Transaction) => string
  secondaryAmountLabel: (t: Transaction) => string | null
  isPending: (id: string) => boolean
  formatNet: (net: number) => string
  netOf: (t: Transaction) => number
  // "Не розподілено: 25,26 lei ≈ 233,95 ₴" — what the receipt's operations
  // are still short of its total (see OperationsDataView.vue's
  // receiptShortfalls), or what they go over it by. Null: they add up, or
  // there's no total to check against.
  shortfallLabel?: string | null
  // Short (not over): offer "Додати операцію" for what's missing.
  canAddMissing?: boolean
  // The lines left out when the receipt was saved (Receipt.note).
  missingNames?: string | null
  // An exchange instead of a receipt: its amount for the header, and how it
  // compares with the day's rate (null while that isn't known).
  exchange?: { amountLabel: string; gainLabel: string | null } | null
}>()
const emit = defineEmits<{ editItem: [Transaction]; editReceipt: []; addMissing: [] }>()

const tagsStore = useTagsStore()

/** Same as OperationsDataView.vue's own visibleTags — silently drops a dangling id (a tag deleted since). */
function visibleTags(tx: Transaction) {
  return (tx.tagIds ?? []).map((id) => tagsStore.byId(id)).filter((tg): tg is NonNullable<typeof tg> => !!tg)
}

const total = computed(() => props.items.reduce((sum, t) => sum + props.netOf(t), 0))

const itemCountLabel = computed(() =>
  pluralize(props.items.length, {
    one: t('receipts.itemCount.one'),
    few: t('receipts.itemCount.few'),
    many: t('receipts.itemCount.many'),
    other: t('receipts.itemCount.other'),
  }),
)
</script>

<template>
  <div class="receipt-card">
    <button type="button" class="receipt-header" @click="!readOnly && emit('editReceipt')">
      <div class="row-icon-wrap">
        <IconCircle v-if="exchange" :icon="TRANSFER_CATEGORY_ICON" :color="TRANSFER_CATEGORY_COLOR" :size="44" />
        <IconCircle v-else icon="mdiReceiptTextOutline" color="#6c6f7d" :size="44" />
        <span v-if="owner" class="owner-badge">
          <OwnerAvatar :profile="owner" :size="18" />
        </span>
      </div>
      <div class="row-text">
        <span class="row-title">{{ merchant || t(exchange ? 'exchange.title' : 'receipts.fallbackTitle') }}</span>
        <span class="row-sub">
          {{ items.length }} {{ itemCountLabel }}<template v-if="accountName"> · {{ accountName }}</template
          ><template v-if="exchange?.gainLabel"> · {{ exchange.gainLabel }}</template>
        </span>
      </div>
      <span v-if="exchange" class="row-amount transfer">{{ exchange.amountLabel }}</span>
      <span v-else class="row-amount expense">{{ formatNet(total) }}</span>
    </button>

    <div class="receipt-items compact-rows">
      <button
        v-for="tx in items"
        :key="tx.id"
        class="receipt-item"
        :class="{ 'receipt-item--static': readOnly }"
        @click="!readOnly && emit('editItem', tx)"
      >
        <div class="row-icon-wrap">
          <IconCircle :icon="rowMeta(tx).icon" :color="rowMeta(tx).color" :square="rowMeta(tx).square" :size="36" />
          <span v-if="isPending(tx.id)" class="pending-badge" :title="t('common.pendingSync')" :aria-label="t('common.pendingSync')">
            <MdiIcon name="mdiClockOutline" :size="10" />
          </span>
        </div>
        <div class="row-text">
          <span class="row-title">{{ rowMeta(tx).title }}</span>
          <span v-if="tx.note" class="row-note">{{ tx.note }}</span>
          <span v-if="visibleTags(tx).length" class="row-tags">
            <span
              v-for="tg in visibleTags(tx)"
              :key="tg.id"
              class="row-tag-chip"
              :style="{ background: tg.color }"
            >
              {{ tg.name }}
            </span>
          </span>
        </div>
        <span class="row-amount-col">
          <span class="row-amount" :class="rowMeta(tx).amountClass">
            {{ primaryAmountLabel(tx) }}
          </span>
          <span v-if="secondaryAmountLabel(tx)" class="row-amount row-amount-secondary" :class="rowMeta(tx).amountClass">
            {{ secondaryAmountLabel(tx) }}
          </span>
        </span>
      </button>
    </div>

    <div v-if="shortfallLabel" class="receipt-shortfall">
      <span class="shortfall-text">
        <span class="shortfall-amount">{{ shortfallLabel }}</span>
        <span v-if="canAddMissing && missingNames" class="shortfall-names">{{ t('receipts.notEntered', { names: missingNames }) }}</span>
      </span>
      <button v-if="canAddMissing && !readOnly" type="button" class="chip shortfall-add" @click="emit('addMissing')">
        <MdiIcon name="mdiPlus" :size="16" />
        {{ t('receipts.addMissing') }}
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.receipt-card {
  background: var(--surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

/* Header = a regular operations-list row (row content is global,
   styles/_content.scss); a receipt's total is always money out, an exchange's
   is money moved. */
.receipt-header {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  background: none;
  border: none;
  padding: 10px 12px;
  cursor: pointer;
  text-align: left;
  color: inherit;
}

.receipt-items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 8px 8px;
}

/* Receipt lines are rows nested in a card: one fill step up (--surface-2);
   the type step down comes from the global .compact-rows. */
.receipt-item {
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

.receipt-item--static {
  cursor: default;
}

/* What the operations are still short of the receipt's total: under the
   lines, in line with them. */
.receipt-shortfall {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px 10px;
}

.shortfall-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shortfall-amount {
  font-size: var(--fs-caption);
  font-weight: 700;
  color: var(--expense);
}

.shortfall-names {
  font-size: var(--fs-caption);
  color: var(--text-muted);
  @include lineClamp(2);
}

.shortfall-add {
  color: var(--accent);
  border-color: var(--accent-line);
}
</style>

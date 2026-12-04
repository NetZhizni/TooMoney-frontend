<script setup lang="ts">
import { computed } from 'vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import OwnerAvatar from '../common/OwnerAvatar.vue'
import { useTagsStore } from '../../stores/tags'
import { pluralize } from '../../utils/format'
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
}>()
const emit = defineEmits<{ editItem: [Transaction]; editReceipt: [] }>()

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
        <IconCircle icon="mdiReceiptTextOutline" color="#6c6f7d" :size="44" />
        <span v-if="owner" class="owner-badge">
          <OwnerAvatar :profile="owner" :size="18" />
        </span>
      </div>
      <div class="row-text">
        <span class="row-title">{{ merchant || t('receipts.fallbackTitle') }}</span>
        <span class="row-sub">
          {{ items.length }} {{ itemCountLabel }}<template v-if="accountName"> · {{ accountName }}</template>
        </span>
      </div>
      <span class="row-amount expense">{{ formatNet(total) }}</span>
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
  </div>
</template>

<style lang="scss" scoped>
.receipt-card {
  background: var(--surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  margin-bottom: 6px;
  overflow: hidden;
}

/* Header = a regular operations-list row (row content is global,
   styles/_content.scss); the receipt total is always money out. */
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
</style>

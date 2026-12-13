<script setup lang="ts">
import { computed } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { useAllAccountsStore } from '../../stores/allAccounts'
import { formatMoney, fullDateLabel } from '../../utils/format'
import { t } from '../../i18n'
import type { CategoryKind, Transaction } from '../../types/models'
import type { PeriodStats } from '../../utils/periodStats'
import type { RankRow } from './CategoryRankList.vue'

/** One row of Overview's "… by category" ranking, opened: its figures for the shown period. */
export interface CategoryStatsDetail extends PeriodStats {
  id: string
  name: string
  icon: string
  color: string
  // Set for a subcategory: the category it belongs to (its share is of that).
  parentName: string | null
  // The "Перекази" pseudo-category (cross-profile transfers).
  isTransfers: boolean
  // Share of the period's whole expense/income, or of the parent category.
  sharePct: number
  // The same figure for the previous period; null for "all time".
  previousTotal: number | null
  deltaPct: number | null
  // A category's breakdown by subcategory (empty for a subcategory itself).
  subcategories: RankRow[]
}

// Same nullable-while-closed convention as the account/category detail sheets.
const props = defineProps<{
  open: boolean
  detail: CategoryStatsDetail | null
  kind: CategoryKind
  // The shown ("Показувати суми в…") currency — every amount here is in it.
  currency: string
  readonly?: boolean
}>()
const emit = defineEmits<{
  close: []
  select: [string]
  viewOperations: [string]
  addOperation: [string]
  openTransaction: [Transaction]
}>()

const allAccounts = useAllAccountsStore()

const title = computed(() => {
  if (props.detail?.isTransfers) return t('overview.transfers')
  return props.detail?.parentName ? t('overview.detail.subcategoryTitle') : t('categories.detail.title')
})

const shareLabel = computed(() => {
  const d = props.detail
  if (!d) return ''
  if (d.parentName) return t('overview.detail.shareOfParent', { pct: d.sharePct, name: d.parentName })
  return t(props.kind === 'income' ? 'overview.detail.shareOfIncome' : 'overview.detail.shareOfExpenses', { pct: d.sharePct })
})

// "vs previous period": more spent is bad and more earned is good, so the
// color follows the money's meaning, not the arrow's direction.
const trend = computed(() => {
  const d = props.detail
  if (!d || d.previousTotal === null) return null
  if (d.deltaPct === null) return d.total > 0 ? { icon: 'mdiCreationOutline', tone: '', label: t('overview.detail.newThisPeriod') } : null
  const up = d.deltaPct > 0
  const good = props.kind === 'income' ? up : !up
  return {
    icon: d.deltaPct === 0 ? 'mdiTrendingNeutral' : up ? 'mdiTrendingUp' : 'mdiTrendingDown',
    tone: d.deltaPct === 0 ? '' : good ? 'good' : 'bad',
    label: t('overview.vsPreviousPeriod', { pct: `${up ? '+' : d.deltaPct < 0 ? '−' : ''}${Math.abs(d.deltaPct)}` }),
  }
})

const largest = computed(() => {
  const l = props.detail?.largest
  if (!l) return null
  const account = allAccounts.byId(l.tx.accountId)
  const date = fullDateLabel(new Date(l.tx.date))
  return {
    tx: l.tx,
    icon: account?.icon ?? 'mdiWalletOutline',
    color: account?.color ?? '#9a9a9e',
    title: l.tx.note || account?.name || date,
    sub: l.tx.note ? `${date} · ${account?.name ?? ''}` : account?.name ? date : '',
    amount: formatMoney(l.amount, props.currency),
    // Its own amount too, when that was in another currency than the shown one.
    original:
      l.tx.currency !== props.currency ? formatMoney(l.tx.amount, l.tx.currency, { currencyDisplay: account?.currencyDisplay }) : null,
  }
})

function subPct(amount: number): number {
  const total = props.detail?.total ?? 0
  return total > 0 ? Math.round((amount / total) * 100) : 0
}
</script>

<template>
  <Modal :open="open" :title="title" @close="emit('close')">
    <template v-if="detail">
      <div class="detail-top">
        <div class="detail-head">
          <IconCircle :icon="detail.icon" :color="detail.color" :size="64" />
          <div class="detail-head-text">
            <span class="detail-name">{{ detail.name }}</span>
            <span class="detail-amount" :class="detail.isTransfers ? 'transfer' : kind">{{ formatMoney(detail.total, currency) }}</span>
            <span class="detail-meta">{{ shareLabel }}</span>
            <span v-if="trend" class="trend" :class="trend.tone">
              <MdiIcon :name="trend.icon" :size="14" />
              {{ trend.label }}
            </span>
          </div>
        </div>

        <div class="btn-row detail-actions">
          <button v-if="!readonly" class="btn btn-primary" @click="emit('addOperation', detail.id)">{{ t('categories.detail.addOperation') }}</button>
          <button class="btn btn-secondary" @click="emit('viewOperations', detail.id)">{{ t('accounts.detail.operations') }}</button>
        </div>

        <div class="metric-row stats">
          <div class="metric">
            <span class="metric-label">{{ t('overview.transactionCount') }}</span>
            <span class="metric-value">{{ detail.count }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">{{ t(kind === 'income' ? 'overview.avgIncome' : 'overview.avgReceipt') }}</span>
            <span class="metric-value">{{ formatMoney(detail.average, currency) }}</span>
          </div>
          <div v-if="detail.previousTotal !== null" class="metric">
            <span class="metric-label">{{ t('overview.detail.previousPeriod') }}</span>
            <span class="metric-value">{{ formatMoney(detail.previousTotal, currency) }}</span>
          </div>
        </div>
      </div>

      <div v-if="detail.subcategories.length" class="sheet-section">
        <h3 class="section-title">{{ t('categories.detail.subcategories') }}</h3>
        <div class="sub-list">
          <component
            :is="sub.static ? 'div' : 'button'"
            v-for="sub in detail.subcategories"
            :key="sub.id"
            class="sub-row"
            :class="{ 'sub-row--static': sub.static }"
            @click="!sub.static && emit('select', sub.id)"
          >
            <IconCircle :icon="sub.icon" :color="sub.color" :size="36" />
            <span class="sub-name">{{ sub.name }}</span>
            <span class="sub-pct">{{ subPct(sub.amount) }}%</span>
            <span class="sub-amount">{{ formatMoney(sub.amount, currency) }}</span>
            <MdiIcon v-if="!sub.static" name="mdiChevronRight" :size="18" color="var(--text-muted)" />
          </component>
        </div>
      </div>

      <div v-if="largest" class="sheet-section">
        <h3 class="section-title">{{ t('overview.detail.largest') }}</h3>
        <button class="largest-row" :class="{ 'largest-row--static': readonly }" :disabled="readonly" @click="emit('openTransaction', largest.tx)">
          <IconCircle :icon="largest.icon" :color="largest.color" :size="36" square />
          <div class="row-text">
            <span class="row-title">{{ largest.title }}</span>
            <span v-if="largest.sub" class="row-sub">{{ largest.sub }}</span>
          </div>
          <span class="row-amount-col">
            <span class="row-amount" :class="detail.isTransfers ? 'transfer' : kind">{{ largest.amount }}</span>
            <span v-if="largest.original" class="row-amount row-amount-secondary" :class="detail.isTransfers ? 'transfer' : kind">{{ largest.original }}</span>
          </span>
        </button>
      </div>
    </template>
  </Modal>
</template>

<style lang="scss" scoped>
/* .detail-* (with .detail-top's 16px stack), .btn-row, .metric-*, .sheet-section and the row text classes are
   global — see DESIGN.md. */
.detail-amount.expense {
  color: var(--expense);
}
.detail-amount.income {
  color: var(--income);
}
.detail-amount.transfer {
  color: var(--transfer);
}

.trend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-caption);
  font-weight: 600;
  color: var(--text-muted);
}
.trend.good {
  color: var(--income);
}
.trend.bad {
  color: var(--expense);
}

/* Inside a sheet: one fill step up, no shadow (DESIGN.md's fill-step rule). */
.stats .metric {
  background: var(--surface-2);
  box-shadow: none;
}

.sub-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sub-row,
.largest-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  border: none;
  background: none;
  padding: 8px 4px;
  border-radius: var(--radius-sm);
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  @include transition((transform, background-color));

  @include hover() {
    background: var(--surface-2);
  }
}

.sub-row--static,
.largest-row--static {
  cursor: default;

  @include hover() {
    background: none;
  }
}

.largest-row:disabled {
  opacity: 1;
}

.sub-name {
  flex: 1;
  min-width: 0;
  font-size: var(--fs-body);
  font-weight: 600;
  @include lineClamp(1);
}

.sub-row--static .sub-name {
  color: var(--text-muted);
  font-weight: 400;
}

.sub-pct {
  flex-shrink: 0;
  font-size: var(--fs-caption);
  color: var(--text-muted);
}

.sub-amount {
  flex-shrink: 0;
  font-size: var(--fs-body);
  font-weight: 700;
}
</style>

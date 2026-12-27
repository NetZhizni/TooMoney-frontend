<script setup lang="ts">
import { computed } from 'vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import OwnerAvatar from '../common/OwnerAvatar.vue'
import { formatMoney } from '../../utils/format'
import { accountTypeLabel } from '../../utils/accountTypes'
import { hasGoal } from '../../utils/savingsGoal'
import { creditStatus } from '../../utils/creditLimit'
import { t } from '../../i18n'
import type { Account, Profile } from '../../types/models'

// `owner` is set only in "view as all" (see stores/viewAs.ts), where this
// list mixes accounts from every family member — badges whose account each
// card is. Left unset the rest of the time, since there's only one owner in view.
// `reordering` adds the handle to drag the card by (see composables/useReorder.ts).
const props = defineProps<{ account: Account; balance: number; pending?: boolean; readonly?: boolean; owner?: Profile | null; reordering?: boolean }>()
defineEmits<{ click: [] }>()

const typeLabel = computed(() => accountTypeLabel(props.account.type, props.balance))

// A savings goal's progress, as a percentage of the target (see utils/savingsGoal.ts) — null without a goal.
const goalPercent = computed(() =>
  hasGoal(props.account) ? Math.round(Math.min(1, Math.max(0, props.balance / props.account.goalAmount!)) * 100) : null,
)

// With a credit limit, what can still be spent (see utils/creditLimit.ts) — null without one.
const credit = computed(() => creditStatus(props.account, props.balance))
const money = (amount: number) => formatMoney(amount, props.account.currency, { currencyDisplay: props.account.currencyDisplay })
</script>

<template>
  <div class="card account-card">
    <button class="card-main" @click="$emit('click')">
      <div class="row-icon-wrap">
        <IconCircle :icon="account.icon" :color="account.color" :size="44" square />
        <span v-if="owner" class="owner-badge">
          <OwnerAvatar :profile="owner" :size="18" />
        </span>
        <span v-if="pending" class="pending-badge" :title="t('common.pendingSync')" :aria-label="t('common.pendingSync')">
          <MdiIcon name="mdiClockOutline" :size="10" />
        </span>
      </div>
      <div class="row-text">
        <span class="row-title">{{ account.name }}</span>
        <span class="meta">
          {{ typeLabel }}
          <MdiIcon v-if="!account.includeInTotal" name="mdiEyeOffOutline" :size="13" color="var(--text-muted)" />
        </span>
        <span v-if="account.note" class="row-note account-note">{{ account.note }}</span>
      </div>
      <!-- Same stacked layout as a cross-currency operation's second amount (OperationsDataView.vue's .row-amount-col). -->
      <span class="row-amount-col">
        <span class="row-amount" :class="{ negative: balance < 0 }">{{ money(balance) }}</span>
        <span v-if="credit" class="credit" :class="{ over: credit.overLimit > 0 }">
          {{ credit.overLimit > 0 ? t('accounts.credit.overLimit', { amount: money(credit.overLimit) }) : t('accounts.credit.available', { amount: money(credit.available) }) }}
        </span>
      </span>
      <!-- Wraps onto its own line under the icon, name and amount (flex-basis: 100%), spanning the whole card. -->
      <span v-if="goalPercent !== null" class="goal" :aria-label="t('accounts.goal.percent', { pct: goalPercent })">
        <span class="goal-track">
          <span class="goal-fill" :style="{ width: `${goalPercent}%`, background: account.color }" />
        </span>
        <span class="goal-pct">{{ t('accounts.goal.percent', { pct: goalPercent }) }}</span>
      </span>
    </button>
    <span v-if="reordering" class="reorder-handle" data-reorder-handle>
      <MdiIcon name="mdiDragHorizontalVariant" :size="24" />
    </span>
  </div>
</template>

<style lang="scss" scoped>
/* Same anatomy as an operations-list row: .card surface, 44px icon, global
   row text/amount classes and badges (styles/_content.scss). */
.account-card {
  display: flex;
  align-items: stretch;
  width: 100%;
  padding: 0;
}

.card-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  padding: 10px 12px;
  cursor: pointer;
  text-align: left;
  color: inherit;
}

/* The handle brings its own space. */
.card-main:not(:last-child) {
  padding-right: 0;
}

.meta {
  font-size: var(--fs-caption);
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 4px;
}

.row-amount.negative {
  color: var(--expense);
}

/* One line in the list, so a long note doesn't stretch the card; the account sheet shows it in full. */
.account-note {
  @include lineClamp(1);
}

/* Wraps onto its own line under the icon, name and amount (flex-basis: 100%). */
.goal {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
}

.goal-track {
  flex: 1;
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.goal-fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-pill);
}

.goal-pct {
  font-size: var(--fs-caption-sm);
  font-weight: 600;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* Wraps between words instead of staying on one line: an over-limit note
   ("Ліміт перевищено на 152 011,30 ₴", longer still in other languages) would
   otherwise widen the whole list past the screen. The amount itself never
   breaks — formatMoney joins it with no-break spaces. */
.credit {
  max-width: 13em;
  font-size: var(--fs-caption);
  font-weight: 600;
  text-align: right;
  color: var(--text-secondary);
  opacity: 0.75;
}

.credit.over {
  color: var(--expense);
  opacity: 1;
}
</style>


<script setup lang="ts">
import { ref } from 'vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { formatMoney } from '../../utils/format'
import { t } from '../../i18n'
import type { RankRow } from './CategoryRankList.vue'

// One row of CategoryRankList and its foldable subcategories. Whether it's
// unfolded lives here rather than in the list, so a tap on the chevron
// re-renders only this row: re-rendering the list would also make its
// TransitionGroup measure every row's position, a forced layout that landed
// on the unfolding animation's first frames.
defineProps<{
  row: RankRow
  // What the row's percentage is a share of (see CategoryRankList's `total`).
  total: number
  currency: string
  // Whether any row of the list has a chevron: a row without one keeps an
  // empty slot where it would be, so every percentage stays in one column.
  hasExpandable: boolean
}>()
const emit = defineEmits<{ select: [string] }>()

const open = ref(false)

function pct(amount: number, of: number): number {
  return of > 0 ? Math.round((amount / of) * 100) : 0
}
</script>

<template>
  <div class="rank-item">
    <div class="rank-line">
      <button class="rank-row" @click="emit('select', row.id)">
        <IconCircle :icon="row.icon" :color="row.color" :size="36" />
        <div class="rank-mid">
          <div class="rank-top">
            <span class="rank-name">{{ row.name }}</span>
            <span class="rank-amount">{{ formatMoney(row.amount, currency) }}</span>
          </div>
          <div class="rank-track">
            <div class="rank-fill" :style="{ width: `${pct(row.amount, total)}%`, background: row.color }" />
          </div>
        </div>
        <span class="rank-pct">{{ pct(row.amount, total) }}%</span>
      </button>
      <button
        v-if="row.children?.length"
        type="button"
        class="rank-toggle"
        :class="{ open }"
        :aria-expanded="open"
        :aria-label="t(open ? 'overview.hideSubcategories' : 'overview.showSubcategories')"
        @click="open = !open"
      >
        <MdiIcon name="mdiChevronDown" :size="20" />
      </button>
      <span v-else-if="hasExpandable" class="rank-toggle-slot" aria-hidden="true" />
    </div>

    <!-- Always rendered, so the height can animate (grid rows 0fr ↔ 1fr);
         `inert` keeps the folded rows out of the tab order and screen readers. -->
    <div v-if="row.children?.length" class="rank-sub" :class="{ open }" :inert="!open">
      <div class="rank-sub-clip">
        <div class="rank-sub-list">
          <component
            :is="sub.static ? 'div' : 'button'"
            v-for="sub in row.children"
            :key="sub.id"
            class="rank-row rank-row--sub"
            :class="{ 'rank-row--static': sub.static }"
            @click="!sub.static && emit('select', sub.id)"
          >
            <IconCircle :icon="sub.icon" :color="sub.color" :size="24" />
            <div class="rank-mid">
              <div class="rank-top">
                <span class="rank-name">{{ sub.name }}</span>
                <span class="rank-amount">{{ formatMoney(sub.amount, currency) }}</span>
              </div>
              <div class="rank-track">
                <!-- Share of its own category, not of the whole period. -->
                <div class="rank-fill" :style="{ width: `${pct(sub.amount, row.amount)}%`, background: sub.color }" />
              </div>
            </div>
            <span class="rank-pct">{{ pct(sub.amount, row.amount) }}%</span>
          </component>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.rank-line {
  display: flex;
  align-items: center;
  gap: 4px;
}

.rank-row {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: inherit;
}

.rank-row--static {
  cursor: default;
}

.rank-row--static .rank-name {
  color: var(--text-muted);
  font-weight: 400;
}

.rank-mid {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rank-top {
  display: flex;
  justify-content: space-between;
  font-size: var(--fs-body);
}

.rank-name {
  font-weight: 600;
  @include lineClamp(1);
}

.rank-amount {
  color: var(--text-secondary);
  flex-shrink: 0;
  margin-left: 8px;
}

.rank-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.rank-fill {
  height: 100%;
  border-radius: var(--radius-pill);
}

.rank-pct {
  font-size: var(--fs-caption);
  color: var(--text-muted);
  width: 34px;
  text-align: right;
  flex-shrink: 0;
}

/* The chevron: as tall as the row's icon, its own tap target next to the row
   (which itself opens the category sheet). */
.rank-toggle,
.rank-toggle-slot {
  flex-shrink: 0;
  width: 32px;
  height: 36px;
}

.rank-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: none;
  padding: 0;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  cursor: pointer;
  @include transition((background-color, color));

  @include hover() {
    background: var(--surface-2);
  }

  :deep(svg) {
    @include transition(transform, var(--dur-base));
  }
}

.rank-toggle.open :deep(svg) {
  transform: rotate(180deg);
}

/* Unfolding: a one-row grid whose row goes 0fr → 1fr animates to the content's
   real height, with no measuring in JS. */
.rank-sub {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows var(--dur-base) var(--ease-standard), opacity var(--dur-base) var(--ease-standard);
}

.rank-sub.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

/* The clipping grid item. It carries no vertical padding: padding here would
   stay visible when the row is at 0fr, so it lives on .rank-sub-list inside. */
.rank-sub-clip {
  min-height: 0;
  overflow: hidden;
}

/* Subcategories sit under their category's name (icon 36 + gap 12 = 48) and
   keep their percentages in the same column as the categories' (chevron 32 + gap 4). */
.rank-sub-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px calc(32px + 4px) 2px 48px;
}

.rank-row--sub {
  flex: none;
  gap: 10px;
}

.rank-row--sub .rank-top {
  font-size: var(--fs-footnote);
}

.rank-row--sub .rank-track {
  height: 4px;
}
</style>

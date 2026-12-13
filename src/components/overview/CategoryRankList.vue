<script setup lang="ts">
import { computed } from 'vue'
import CategoryRankItem from './CategoryRankItem.vue'
import { t } from '../../i18n'

export interface RankRow {
  id: string
  name: string
  icon: string
  color: string
  amount: number
  // A category's subcategories, for the chevron that unfolds them under it.
  children?: RankRow[]
  // Shown but not tappable (a category's operations filed under no subcategory).
  static?: boolean
}

// `total`: what a row's percentage is a share of. Defaults to the sum of
// `rows` — right for tags, which overlap and so have no other whole.
const props = defineProps<{ rows: RankRow[]; currency: string; total?: number }>()
const emit = defineEmits<{ select: [string] }>()

const total = computed(() => props.total ?? props.rows.reduce((s, r) => s + r.amount, 0))

// Rows with no chevron keep an empty slot where it would be, so every
// percentage stays in one column.
const hasExpandable = computed(() => props.rows.some((r) => r.children?.length))
</script>

<template>
  <!-- Each row folds its subcategories open on its own (see CategoryRankItem),
       so this list, and its TransitionGroup, only re-render when the rows do. -->
  <TransitionGroup tag="div" name="rank-item" class="rank-list">
    <CategoryRankItem
      v-for="row in rows"
      :key="row.id"
      :row="row"
      :total="total"
      :currency="currency"
      :has-expandable="hasExpandable"
      @select="emit('select', $event)"
    />
    <p v-if="!rows.length" key="empty" class="empty">{{ t('overview.noDataForPeriod') }}</p>
  </TransitionGroup>
</template>

<style lang="scss" scoped>
.rank-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* These land on each CategoryRankItem's root: a child component's root
   element also carries this component's scope attribute. */
.rank-item-move,
.rank-item-enter-active,
.rank-item-leave-active {
  @include transition((transform, opacity), var(--dur-base));
}
.rank-item-enter-from,
.rank-item-leave-to {
  opacity: 0;
  transform: translateX(-10px);
}
.rank-item-leave-active {
  position: absolute;
  width: 100%;
}
</style>

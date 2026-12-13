<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import MdiIcon from './MdiIcon.vue'
import { ICON_NAMES, POPULAR_ICONS, POPULAR_LOGOS, hasSimpleIcons, iconLabel, loadSimpleIcons } from '../../utils/icons'
import type { IconSearch } from '../../icons/searchIndex'
import { t } from '../../i18n'

const props = defineProps<{ modelValue: string; color: string }>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()

const RESULT_LIMIT = 150

const query = ref('')

// One search over icons and logos, in every app language (src/icons/). Its
// data is a lazy chunk, loaded with the logos when the picker opens; until
// both arrive, a query matches English icon names only.
const search = shallowRef<IconSearch | null>(null)

onMounted(async () => {
  try {
    const [simpleIcons, { createIconSearch }] = await Promise.all([loadSimpleIcons(), import('../../icons/searchIndex')])
    search.value = createIconSearch(ICON_NAMES, simpleIcons)
  } catch (error) {
    console.warn('[icons] icon search failed to load', error)
  }
})

const results = computed(() => {
  const q = query.value.trim()
  if (!q) return hasSimpleIcons() ? [...POPULAR_ICONS, ...POPULAR_LOGOS] : POPULAR_ICONS
  if (search.value) return search.value(q, RESULT_LIMIT)
  const lower = q.toLowerCase()
  return ICON_NAMES.filter((n) => iconLabel(n).toLowerCase().includes(lower)).slice(0, RESULT_LIMIT)
})

function pick(name: string) {
  emit('update:modelValue', name)
}
</script>

<template>
  <div class="picker">
    <input v-model="query" type="text" :placeholder="t('common.searchIcon')" :aria-label="t('common.searchIcon')" class="search" />
    <div class="grid scrollbar-none">
      <button
        v-for="name in results"
        :key="name"
        class="cell"
        :class="{ selected: name === props.modelValue }"
        :title="iconLabel(name)"
        @click="pick(name)"
      >
        <MdiIcon :name="name" :size="22" :color="name === props.modelValue ? props.color : 'var(--text-secondary)'" />
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.search {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 10px 14px;
  font-size: var(--fs-body);
  color: var(--text-primary);
  outline: none;
}

/* Fills what the picker's container leaves under the search (a fixed-height
   tab in IconColorPickerModal), so a short result list doesn't shrink the
   sheet; rows stay packed at the top instead of stretching to fill it. */
.grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  align-content: start;
  gap: 6px;
  @include overflow(y);
  padding: 4px;
}

.cell {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  cursor: pointer;
}

.cell.selected {
  border-color: currentColor;
  background: var(--surface);
}
</style>

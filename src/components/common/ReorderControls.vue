<script setup lang="ts">
import { computed } from 'vue'
import MdiIcon from './MdiIcon.vue'
import OptionListModal, { type ListOption } from './OptionListModal.vue'
import type { Reorder } from '../../composables/useReorder'
import { t } from '../../i18n'

/**
 * What a list the user can put in order needs besides its rows (see
 * composables/useReorder.ts): the move menu a tap on a row opens, and what
 * screen readers hear after a move. Goes right under the list. On a page, the
 * way into the mode and out of it is <PageFab>; a popup has none, so there
 * the button is here, with a hint in its place while the mode is on, and
 * "Done" is the popup's own.
 */
const props = defineProps<{ reorder: Reorder; inPopup?: boolean }>()

const isGrid = computed(() => props.reorder.layout === 'grid')

/** The menu's arrows: along the list, or along a grid's rows, the way they're read. */
function arrows() {
  if (!isGrid.value) return { back: 'Up', forward: 'Down' }
  return document.documentElement.dir === 'rtl' ? { back: 'Right', forward: 'Left' } : { back: 'Left', forward: 'Right' }
}

const menuOptions = computed<ListOption[]>(() => {
  const menu = props.reorder.menu
  if (!menu) return []
  const { back, forward } = arrows()
  const options: ListOption[] = []
  if (!menu.isFirst) {
    options.push(
      { value: 'first', label: t('reorder.first'), icon: `mdiArrowCollapse${back}` },
      { value: 'earlier', label: t(isGrid.value ? 'reorder.before' : 'reorder.earlier'), icon: `mdiArrow${back}` },
    )
  }
  if (!menu.isLast) {
    options.push(
      { value: 'later', label: t(isGrid.value ? 'reorder.after' : 'reorder.later'), icon: `mdiArrow${forward}` },
      { value: 'last', label: t('reorder.last'), icon: `mdiArrowCollapse${forward}` },
    )
  }
  return options
})
</script>

<template>
  <template v-if="inPopup">
    <p v-if="reorder.active" class="hint">{{ t('reorder.hint') }}</p>
    <button v-else-if="reorder.canReorder" class="reorder-toggle" @click="reorder.enter()">
      <MdiIcon name="mdiSwapVertical" :size="18" />
      {{ t('reorder.start') }}
    </button>
  </template>
  <p class="visually-hidden" role="status">{{ reorder.announcement }}</p>

  <OptionListModal
    :open="reorder.menu !== null"
    :title="t('reorder.menuTitle', { name: reorder.menu?.name ?? '' })"
    :options="menuOptions"
    selected=""
    @select="reorder.chooseStep"
    @close="reorder.closeMenu()"
  />
</template>

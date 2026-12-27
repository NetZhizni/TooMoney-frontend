<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import MdiIcon from './MdiIcon.vue'
import OptionListModal, { type ListOption } from './OptionListModal.vue'
import { usePopupsStore } from '../../stores/popups'
import { useServerStore } from '../../stores/server'
import type { Reorder } from '../../composables/useReorder'
import type { TransactionType } from '../../types/models'
import { cameraSupported } from '../../utils/camera'
import { pickImageFile, readClipboardImage } from '../../utils/imageFile'
import { t } from '../../i18n'

/** One line of the "⋯" menu. */
export interface PageAction {
  label: string
  /** An @mdi/js export name. */
  icon: string
  sublabel?: string
  /** The heading it's under, with its neighbours of the same group. */
  group?: string
  run: () => void
}

/**
 * The floating buttons at the bottom right of a main page. "+" is the same
 * everywhere: a new operation, in one tap. "⋯" next to it opens the page's
 * rarer actions, after the ways to photograph a receipt, which every page with
 * a menu has.
 *
 * Goes last in the page's scrolling content: it also leaves the room there
 * for the last item to be scrolled out from under the buttons
 * (.fab-clearance in styles/_buttons.scss).
 *
 * Whatever is in the default slot takes the buttons' place, for a mode of the
 * page; empty, it doesn't count. "Done" of the list in `reorder` comes by itself.
 */
const props = defineProps<{
  /** The page's own actions. Not given: no "⋯". */
  actions?: PageAction[]
  /** The page's list the user can put in order: adds "Change order" to the menu. */
  reorder?: Reorder
  /** Said under "Change order". */
  reorderNote?: string
  /** What a new operation starts as. */
  presetType?: TransactionType
  presetCategoryId?: string
}>()

const popups = usePopupsStore()
const server = useServerStore()

/** "Receipt photo": where the photo comes from. All of them end in ReceiptEditModal, reading it. */
const receiptPhoto = computed<PageAction[]>(() => {
  if (!server.canScanReceipts) return []
  const group = t('receipts.capture.photoTitle')
  const all: PageAction[] = [
    { group, label: t('receipts.capture.choosePhoto'), sublabel: t('receipts.capture.fromGallery'), icon: 'mdiImageMultipleOutline', run: chooseReceiptPhoto },
    { group, label: t('receipts.capture.pasteFromClipboard'), sublabel: t('receipts.capture.screenshotHint'), icon: 'mdiClipboardOutline', run: pasteReceiptPhoto },
  ]
  if (cameraSupported()) all.unshift({ group, label: t('receipts.capture.takePhoto'), sublabel: t('receipts.capture.enableCamera'), icon: 'mdiCameraOutline', run: () => popups.openReceiptCapture('camera') })
  return all
})

async function chooseReceiptPhoto() {
  const file = await pickImageFile()
  if (file) popups.openReceiptEdit({ scanFile: file })
}

// The popup to paste into is only for when the clipboard can't be read, or holds no image.
async function pasteReceiptPhoto() {
  let file: File | null
  try {
    file = await readClipboardImage()
  } catch (error) {
    console.warn('[receipt photo] the clipboard can\'t be read, asking to paste', error)
    popups.openReceiptCapture('clipboard')
    return
  }
  if (file) popups.openReceiptEdit({ scanFile: file })
  else popups.openReceiptCapture('clipboard', { nothingToPaste: true })
}

const menu = computed<PageAction[]>(() => {
  const { actions, reorder } = props
  if (!actions) return []
  const all = [...receiptPhoto.value, ...actions]
  if (reorder?.canReorder) all.push({ label: t('reorder.start'), icon: 'mdiSwapVertical', sublabel: props.reorderNote, run: reorder.enter })
  return all
})
const menuOptions = computed<ListOption[]>(() => menu.value.map(({ label, icon, sublabel, group }, index) => ({ value: String(index), label, icon, sublabel, group })))
const menuOpen = ref(false)

function addOperation() {
  popups.openTransactionForm({ presetType: props.presetType, presetCategoryId: props.presetCategoryId })
}

const row = ref<HTMLElement | null>(null)

// What a mode puts in the row can be taller than the buttons (a text that
// wraps), and the room left for it grows along.
const rowHeight = ref<number | null>(null)
const observer = new ResizeObserver(() => (rowHeight.value = row.value?.offsetHeight || null))
onMounted(() => row.value && observer.observe(row.value))
onBeforeUnmount(() => observer.disconnect())

// The menu closes first and the action runs a tick later: a popup closing and
// another opening in the same flush can crash Vue's patcher (see App.vue). It
// still counts as the tap's own, which the system's file picker and the
// clipboard insist on.
async function onSelect(value: string) {
  const action = menu.value[Number(value)]
  menuOpen.value = false
  await nextTick()
  action?.run()
  await nextTick()
  // A mode took the place of the "⋯" the focus had come back to.
  if (document.activeElement === document.body) row.value?.querySelector('button')?.focus()
}
</script>

<template>
  <div class="fab-clearance" :style="rowHeight ? { '--fab-row-height': `${rowHeight}px` } : undefined" aria-hidden="true" />

  <!-- Teleported to <body>: position:fixed only escapes the page transition's
       transform (App.vue animates route roots with `transform`) if the row
       isn't a descendant of the transformed element — otherwise that
       transform makes it fixed's containing block, and the buttons briefly
       render at the transformed box's edges before snapping to their real
       viewport-fixed spot once the transition ends. -->
  <Teleport to="body">
    <div ref="row" class="fab-row">
      <button v-if="reorder?.active" class="fab fab--label" @click="reorder.exit()">
        <MdiIcon name="mdiCheck" :size="22" />
        {{ t('common.done') }}
      </button>
      <slot v-else>
        <button v-if="menu.length" class="fab fab--secondary" :aria-label="t('common.moreActions')" @click="menuOpen = true">
          <MdiIcon name="mdiDotsHorizontal" :size="22" />
        </button>
        <button class="fab" :aria-label="t('transactions.ops.addOperationAria')" @click="addOperation">
          <MdiIcon name="mdiPlus" :size="26" />
        </button>
      </slot>
    </div>
  </Teleport>

  <OptionListModal :open="menuOpen" :title="t('common.moreActions')" :options="menuOptions" selected="" @select="onSelect" @close="menuOpen = false" />
</template>

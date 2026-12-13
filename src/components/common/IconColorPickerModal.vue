<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from './Modal.vue'
import IconPicker from './IconPicker.vue'
import ColorPicker from './ColorPicker.vue'
import IconCircle from './IconCircle.vue'
import Segmented, { type SegmentedOption } from './Segmented.vue'
import { t } from '../../i18n'

type Tab = 'icon' | 'color'

const props = defineProps<{ open: boolean; icon: string; color: string; top?: boolean }>()
const emit = defineEmits<{ close: []; 'update:icon': [string]; 'update:color': [string] }>()

const tab = ref<Tab>('icon')
const tabOptions = computed<SegmentedOption[]>(() => [
  { value: 'icon', label: t('common.icon') },
  { value: 'color', label: t('common.color') },
])

// Staged locally while browsing — nothing is applied to the "Рахунок" /
// "Витрати" / "Доходи" edit popup underneath until "Обрати" is pressed.
const localIcon = ref(props.icon)
const localColor = ref(props.color)
const changed = computed(() => localIcon.value !== props.icon || localColor.value !== props.color)

// This component stays permanently mounted (nested inside the also-permanent
// Account/CategoryFormModal) — re-stage from the current icon/color every
// time it's (re)opened instead of only once at setup.
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    localIcon.value = props.icon
    localColor.value = props.color
    tab.value = 'icon'
  },
)

function confirm() {
  emit('update:icon', localIcon.value)
  emit('update:color', localColor.value)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="t('common.iconAndColor')" :top="top" @close="emit('close')">
    <div class="icon-color">
      <div class="preview">
        <IconCircle :icon="localIcon" :color="localColor" :size="88" />
      </div>

      <!-- Segmented's sliding panel: both tabs are the same fixed height, so
           the sheet never resizes as you switch. -->
      <Segmented :model-value="tab" :options="tabOptions" @update:model-value="(v) => (tab = v as Tab)">
        <div class="pane">
          <IconPicker
            v-if="tab === 'icon'"
            :model-value="localIcon"
            :color="localColor"
            @update:model-value="(v) => (localIcon = v)"
          />
          <ColorPicker v-else :model-value="localColor" @update:model-value="(v) => (localColor = v)" />
        </div>
      </Segmented>

      <button type="button" class="btn btn-primary btn-block" :disabled="!changed" @click="confirm">{{ t('common.choose') }}</button>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* Preview, the tabs, their panel, then the button. */
.icon-color {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preview {
  display: flex;
  justify-content: center;
}

/* Every tab is this tall: the icon search (about 42px), its 10px gap and
   five-and-a-half rows of icons. The palette fits inside it whole, and each
   picker fills it, scrolling its own grid. */
.pane {
  display: flex;
  flex-direction: column;
  height: 280px;
}

.pane > * {
  flex: 1;
  min-height: 0;
}
</style>

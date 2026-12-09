<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from './Modal.vue'
import IconPicker from './IconPicker.vue'
import ColorPicker from './ColorPicker.vue'
import IconCircle from './IconCircle.vue'
import MdiIcon from './MdiIcon.vue'
import { t } from '../../i18n'

const props = defineProps<{ open: boolean; icon: string; color: string; top?: boolean }>()
const emit = defineEmits<{ close: []; 'update:icon': [string]; 'update:color': [string] }>()

const tab = ref<'icon' | 'color'>('icon')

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

      <div class="picker-body">
        <div class="tab-switch">
          <button class="tab-btn" :class="{ active: tab === 'icon' }" @click="tab = 'icon'">
            <MdiIcon name="mdiStarOutline" :size="18" />
            <span>{{ t('common.icon') }}</span>
          </button>
          <button class="tab-btn" :class="{ active: tab === 'color' }" @click="tab = 'color'">
            <MdiIcon name="mdiPaletteOutline" :size="18" />
            <span>{{ t('common.color') }}</span>
          </button>
        </div>

        <IconPicker
          v-if="tab === 'icon'"
          :model-value="localIcon"
          :color="localColor"
          @update:model-value="(v) => (localIcon = v)"
        />
        <ColorPicker v-else :model-value="localColor" @update:model-value="(v) => (localColor = v)" />
      </div>

      <button type="button" class="btn btn-primary btn-block" :disabled="!changed" @click="confirm">{{ t('common.choose') }}</button>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* Preview, then the tabs with their picker, then the button. */
.icon-color {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.picker-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.preview {
  display: flex;
  justify-content: center;
}

.tab-switch {
  display: flex;
  justify-content: center;
  gap: 10px;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  padding: 10px 16px;
  border-radius: var(--radius-pill);
  font-size: var(--fs-footnote);
  font-weight: 600;
  cursor: pointer;
  @include transition();
}

.tab-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

</style>


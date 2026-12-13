<script setup lang="ts">
import Modal from './Modal.vue'
import MdiIcon from './MdiIcon.vue'

/**
 * Generic "pick one from a short list" popup — same row/active-state look as
 * CurrencyPickerModal, minus the search/favorites machinery that one needs
 * for ~160 entries. Built for Settings' number-format/date-format pickers,
 * but reusable for any future small enum choice: options carry their own
 * `sublabel` so a caller can show a live preview (e.g. "1 234,56") next to
 * the option's name instead of this component needing to know how to render one.
 * As an action menu (an operation's long-press menu), options carry a leading
 * `icon`, and `danger` marks a destructive one (delete) in --expense.
 */
export interface ListOption {
  value: string
  label: string
  sublabel?: string
  /** An @mdi/js export name ('mdiPencilOutline'), drawn before the label. */
  icon?: string
  danger?: boolean
}

const props = defineProps<{ open: boolean; title: string; options: ListOption[]; selected: string; top?: boolean }>()
const emit = defineEmits<{ close: []; select: [string] }>()

function choose(value: string) {
  emit('select', value)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="title" :top="top" @close="emit('close')">
    <button
      v-for="opt in options"
      :key="opt.value"
      class="option-row"
      :class="{ selected: opt.value === props.selected, danger: opt.danger }"
      @click="choose(opt.value)"
    >
      <MdiIcon v-if="opt.icon" :name="opt.icon" :size="20" class="option-icon" />
      <span class="option-text">
        <span class="option-label">{{ opt.label }}</span>
        <span v-if="opt.sublabel" class="option-sub">{{ opt.sublabel }}</span>
      </span>
      <MdiIcon v-if="opt.value === props.selected" name="mdiCheck" :size="18" color="var(--accent)" />
    </button>
  </Modal>
</template>

<style lang="scss" scoped>
/* .option-row / .option-label / .option-sub are global (styles/_content.scss). */
.option-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* The same 20px glyphs as the transaction form's footer actions, in a 28px slot. */
.option-icon {
  flex-shrink: 0;
  margin: 0 4px;
  color: var(--text-secondary);
}

.option-row.danger .option-icon,
.option-row.danger .option-label {
  color: var(--expense);
}
</style>


<script setup lang="ts">
import { computed } from 'vue'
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
 * Neighbours with the same `group` go together under it as a heading.
 */
export interface ListOption {
  value: string
  label: string
  sublabel?: string
  /** An @mdi/js export name ('mdiPencilOutline'), drawn before the label. */
  icon?: string
  danger?: boolean
  group?: string
}

const props = defineProps<{ open: boolean; title: string; options: ListOption[]; selected: string; top?: boolean }>()
const emit = defineEmits<{ close: []; select: [string] }>()

const sections = computed(() => {
  const all: { group?: string; options: ListOption[] }[] = []
  for (const option of props.options) {
    const last = all[all.length - 1]
    if (last && last.group === option.group) last.options.push(option)
    else all.push({ group: option.group, options: [option] })
  }
  return all
})

function choose(value: string) {
  emit('select', value)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="title" :top="top" @close="emit('close')">
    <div v-for="(section, index) in sections" :key="index" class="option-section" :role="section.group ? 'group' : undefined" :aria-label="section.group">
      <p v-if="section.group" class="group-label" aria-hidden="true">{{ section.group }}</p>
      <button
        v-for="opt in section.options"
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
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* .option-row / .option-label / .option-sub and .group-label are global (styles/_content.scss). */
.option-section + .option-section {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

/* In line with the options' own 8px, icon slot included. */
.group-label {
  margin: 0 12px 4px;
}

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


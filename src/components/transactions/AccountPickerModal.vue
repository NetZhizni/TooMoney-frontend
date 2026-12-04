<script setup lang="ts">
import { computed } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { formatMoney } from '../../utils/format'
import { t } from '../../i18n'
import type { AccountPickerItem } from '../../types/pickerItems'

const props = defineProps<{ open: boolean; title: string; items: AccountPickerItem[]; selectedId?: string }>()
const emit = defineEmits<{ close: []; select: [string] }>()

// The plain-accounts / savings groups always lead (matches the reference
// app's Счета / Сбережения order); any other group (a family member's name,
// for a transfer's foreign destinations) falls in after, alphabetically.
const GROUP_ORDER = computed(() => [t('transactions.picker.groupAccounts'), t('transactions.picker.groupSavings')])

const groups = computed(() => {
  const byLabel = new Map<string, AccountPickerItem[]>()
  for (const item of props.items) {
    if (!byLabel.has(item.group)) byLabel.set(item.group, [])
    byLabel.get(item.group)!.push(item)
  }
  const labels = [...byLabel.keys()].sort((a, b) => {
    const order = GROUP_ORDER.value
    const ai = order.indexOf(a)
    const bi = order.indexOf(b)
    if (ai !== -1 || bi !== -1) return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi)
    return a.localeCompare(b)
  })
  return labels.map((label) => ({ label, items: byLabel.get(label)! }))
})

// A quick double tap lands its second tap on the same row while the sheet is
// still playing its leave animation — ignore it. Otherwise the caller gets a
// second `select` after it has already reset which slot the picker was for
// (TransactionFormModal's showAccountPicker), and a transfer's destination
// account ended up written into "З рахунку" as well.
function choose(id: string) {
  if (!props.open) return
  emit('select', id)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="title" top @close="emit('close')">
    <div v-if="!items.length" class="empty">{{ t('transactions.picker.noAccounts') }}</div>
    <template v-for="group in groups" :key="group.label">
      <p class="group-label">{{ group.label }}</p>
      <button
        v-for="item in group.items"
        :key="item.id"
        class="option-row"
        :class="{ selected: item.id === selectedId }"
        @click="choose(item.id)"
      >
        <IconCircle :icon="item.icon" :color="item.color" :size="36" square />
        <span class="option-label">{{ item.name }}</span>
        <span
          v-if="item.balance != null"
          class="balance"
          :class="{ negative: item.balance < 0, zero: item.balance === 0 }"
        >
          {{ formatMoney(item.balance, item.currency, { currencyDisplay: item.currencyDisplay }) }}
        </span>
        <MdiIcon v-if="item.id === selectedId" name="mdiCheck" :size="18" color="var(--accent)" />
      </button>
    </template>
  </Modal>
</template>

<style lang="scss" scoped>
/* .group-label, .option-row / .option-label and .empty are global — see DESIGN.md. */
.group-label:first-of-type {
  margin-top: 4px;
}

.balance {
  font-size: var(--fs-body);
  font-weight: 600;
  color: var(--income);
  flex-shrink: 0;
}

.balance.negative {
  color: var(--expense);
}

.balance.zero {
  color: var(--text-muted);
}
</style>


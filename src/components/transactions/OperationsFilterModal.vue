<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import AmountFieldButton from '../common/AmountFieldButton.vue'
import { useAccountsStore } from '../../stores/accounts'
import { useCategoriesStore } from '../../stores/categories'
import { useTagsStore } from '../../stores/tags'
import { useSettingsStore } from '../../stores/settings'
import { t } from '../../i18n'
import type { MessageKey } from '../../i18n'
import type { TransactionType } from '../../types/models'

export interface OperationsFilters {
  accountIds: string[]
  types: TransactionType[]
  categoryIds: string[] // top-level and/or subcategory ids, matched against a transaction's own categoryId/subcategoryId
  tagIds: string[] // matched against a transaction's own tagIds — ANY overlap counts (see Transaction.tagIds)
  minAmount: number | null
  maxAmount: number | null
  dateFrom: string // yyyy-mm-dd, empty = unset
  dateTo: string
}

const props = defineProps<{ open: boolean; modelValue: OperationsFilters }>()
const emit = defineEmits<{ 'update:modelValue': [OperationsFilters]; close: [] }>()

const accounts = useAccountsStore()
const categories = useCategoriesStore()
const tags = useTagsStore()
const settings = useSettingsStore()
/**
 * A copy to edit, arrays included: a shallow `{ ...filters }` would share the
 * applied filters' own arrays, so every chip tapped here would re-filter the
 * list behind before "Apply", and closing without applying would keep it.
 */
function copyFilters(filters: OperationsFilters): OperationsFilters {
  return {
    ...filters,
    accountIds: [...filters.accountIds],
    types: [...filters.types],
    categoryIds: [...filters.categoryIds],
    tagIds: [...filters.tagIds],
  }
}

// The draft: nothing in it reaches the list until "Apply" (or "Reset all").
const form = reactive<OperationsFilters>(copyFilters(props.modelValue))

// Stays permanently mounted — re-stage the draft from the committed filters
// every time it's reopened, so a dismissed-without-applying edit never lingers.
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) Object.assign(form, copyFilters(props.modelValue))
  },
)

const TYPE_OPTIONS: Array<{ value: TransactionType; labelKey: MessageKey }> = [
  { value: 'expense', labelKey: 'categories.form.expenseType' },
  { value: 'income', labelKey: 'categories.form.incomeType' },
  { value: 'transfer', labelKey: 'transactions.form.typeTransfer' },
]

// Both kinds — operations aren't scoped to one. One after the other: each has an order of its own.
const topCategories = computed(() => [...categories.topLevel('expense'), ...categories.topLevel('income')])

// Archived tags stay filterable (finding a finished trip's operations is
// exactly what one is still good for), just listed after the active ones.
const filterTags = computed(() => [...tags.active, ...tags.archived])

function toggleAccount(id: string) {
  const idx = form.accountIds.indexOf(id)
  if (idx === -1) form.accountIds.push(id)
  else form.accountIds.splice(idx, 1)
}

function toggleType(t: TransactionType) {
  const idx = form.types.indexOf(t)
  if (idx === -1) form.types.push(t)
  else form.types.splice(idx, 1)
}

function toggleCategory(id: string) {
  const idx = form.categoryIds.indexOf(id)
  if (idx === -1) form.categoryIds.push(id)
  else form.categoryIds.splice(idx, 1)
}

function toggleTag(id: string) {
  const idx = form.tagIds.indexOf(id)
  if (idx === -1) form.tagIds.push(id)
  else form.tagIds.splice(idx, 1)
}

// Copied out too, so the applied filters never share an array with the draft.
function apply() {
  emit('update:modelValue', copyFilters(form))
  emit('close')
}

function resetAll() {
  form.accountIds = []
  form.types = []
  form.categoryIds = []
  form.tagIds = []
  form.minAmount = null
  form.maxAmount = null
  form.dateFrom = ''
  form.dateTo = ''
  emit('update:modelValue', copyFilters(form))
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="t('transactions.filter.title')" @close="emit('close')">
    <div class="field">
      <label>{{ t('transactions.filter.accounts') }}</label>
      <div class="chip-grid">
        <button
          v-for="a in accounts.all"
          :key="a.id"
          class="chip acc-chip"
          :class="{ selected: form.accountIds.includes(a.id) }"
          @click="toggleAccount(a.id)"
        >
          <IconCircle :icon="a.icon" :color="a.color" :size="24" square />
          <span>{{ a.name }}</span>
        </button>
      </div>
    </div>

    <div class="field">
      <label>{{ t('transactions.filter.categories') }}</label>
      <div class="cat-filter-list scrollbar-none">
        <div v-for="c in topCategories" :key="c.id" class="cat-filter-group">
          <button
            class="chip acc-chip"
            :class="{ selected: form.categoryIds.includes(c.id) }"
            @click="toggleCategory(c.id)"
          >
            <IconCircle :icon="c.icon" :color="c.color" :size="24" />
            <span>{{ c.name }}</span>
          </button>
          <div v-if="categories.childrenOf(c.id).length" class="subcat-chips">
            <button
              v-for="s in categories.childrenOf(c.id)"
              :key="s.id"
              class="chip subcat-chip-sm"
              :class="{ selected: form.categoryIds.includes(s.id) }"
              @click="toggleCategory(s.id)"
            >
              {{ s.name }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="field">
      <label>{{ t('transactions.filter.tags') }}</label>
      <div class="chip-grid">
        <button
          v-for="tg in filterTags"
          :key="tg.id"
          class="chip acc-chip"
          :class="{ selected: form.tagIds.includes(tg.id), archived: tg.archived }"
          @click="toggleTag(tg.id)"
        >
          <IconCircle icon="mdiTagOutline" :color="tg.color" :size="24" />
          <span>{{ tg.name }}</span>
        </button>
      </div>
    </div>

    <div class="field">
      <label>{{ t('transactions.filter.type') }}</label>
      <div class="segmented multi">
        <button
          v-for="opt in TYPE_OPTIONS"
          :key="opt.value"
          :class="{ active: form.types.includes(opt.value) }"
          @click="toggleType(opt.value)"
        >
          {{ t(opt.labelKey) }}
        </button>
      </div>
    </div>

    <div class="row-2">
      <div class="field">
        <label>{{ t('transactions.filter.amountFrom') }}</label>
        <AmountFieldButton
          v-model="form.minAmount"
          :currency="settings.baseCurrency"
          :label="t('transactions.filter.amountFrom')"
          placeholder="0"
          clearable
        />
      </div>
      <div class="field">
        <label>{{ t('transactions.filter.amountTo') }}</label>
        <AmountFieldButton
          v-model="form.maxAmount"
          :currency="settings.baseCurrency"
          :label="t('transactions.filter.amountTo')"
          placeholder="∞"
          clearable
        />
      </div>
    </div>

    <div class="field">
      <label>{{ t('transactions.filter.customPeriod') }}</label>
      <div class="row-2">
        <input v-model="form.dateFrom" type="date" :aria-label="t('transactions.filter.dateFrom')" />
        <input v-model="form.dateTo" type="date" :aria-label="t('transactions.filter.dateTo')" />
      </div>
    </div>

    <div class="btn-row actions">
      <button class="btn btn-ghost" @click="resetAll">{{ t('transactions.filter.resetAll') }}</button>
      <button class="btn btn-primary" @click="apply">{{ t('transactions.filter.apply') }}</button>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* .chip, .chip-grid and the plain .segmented toggle row are global — see DESIGN.md. */

/* Chip with a leading 28px icon/avatar: tighter left padding around it. */
.acc-chip {
  padding-left: 4px;
}

.acc-chip.selected {
  border-color: var(--accent);
  color: var(--text-primary);
  background: var(--accent-soft);
}

.acc-chip.archived:not(.selected) {
  opacity: 0.6;
}

.cat-filter-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 260px;
  @include overflow(y);
  padding-right: 2px;
}

.cat-filter-group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.subcat-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-left: calc(4px + 24px + 6px); // under the label: chip inset + icon + gap
}

.subcat-chip-sm {
  min-height: 28px;
  font-size: var(--fs-caption);
}

.subcat-chip-sm.selected {
  background: var(--accent);
  border-color: var(--accent);
}

.row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.actions {
  margin-top: 8px;
}

</style>


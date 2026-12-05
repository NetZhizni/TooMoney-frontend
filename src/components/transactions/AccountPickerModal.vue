<script setup lang="ts">
import { computed } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import MdiIcon from '../common/MdiIcon.vue'
import OwnerAvatar from '../common/OwnerAvatar.vue'
import { useProfilesStore } from '../../stores/profiles'
import { formatMoney } from '../../utils/format'
import { ACCOUNT_TYPE_OPTIONS } from '../../utils/accountTypes'
import { t } from '../../i18n'
import type { AccountType, Profile } from '../../types/models'
import type { AccountPickerItem } from '../../types/pickerItems'

const props = defineProps<{ open: boolean; title: string; items: AccountPickerItem[]; selectedId?: string }>()
const emit = defineEmits<{ close: []; select: [string] }>()

const profiles = useProfilesStore()

interface TypeGroup {
  type: AccountType
  label: string
  items: AccountPickerItem[]
}

/** One person's accounts: the viewer's own first (no heading), then each other family member's under their avatar and name. */
interface OwnerSection {
  key: string
  owner: Profile | null
  ownerName: string | null
  groups: TypeGroup[]
}

// Same split, in the same order, as the Accounts page tabs (see
// utils/accountTypes.ts) — for the viewer's own accounts and for every other
// member's alike.
function byType(items: AccountPickerItem[]): TypeGroup[] {
  return ACCOUNT_TYPE_OPTIONS.map((o) => ({ type: o.value, label: t(o.groupLabelKey), items: items.filter((i) => i.type === o.value) })).filter(
    (g) => g.items.length > 0,
  )
}

const sections = computed<OwnerSection[]>(() => {
  const own: AccountPickerItem[] = []
  const foreign = new Map<string, AccountPickerItem[]>()
  for (const item of props.items) {
    if (!item.ownerId) own.push(item)
    else if (foreign.has(item.ownerId)) foreign.get(item.ownerId)!.push(item)
    else foreign.set(item.ownerId, [item])
  }
  const others = [...foreign].map(([uid, items]) => {
    const owner = profiles.byId(uid) ?? null
    return { key: uid, owner, ownerName: owner?.displayName ?? t('transactions.picker.otherProfile'), groups: byType(items) }
  })
  others.sort((a, b) => a.ownerName.localeCompare(b.ownerName))
  return own.length ? [{ key: 'own', owner: null, ownerName: null, groups: byType(own) }, ...others] : others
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
    <template v-for="section in sections" :key="section.key">
      <div v-if="section.ownerName" class="owner-heading">
        <OwnerAvatar v-if="section.owner" :profile="section.owner" :size="24" />
        <span>{{ section.ownerName }}</span>
      </div>
      <template v-for="group in section.groups" :key="group.type">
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
    </template>
  </Modal>
</template>

<style lang="scss" scoped>
/* .group-label, .option-row / .option-label and .empty are global — see DESIGN.md. */
.group-label:first-of-type {
  margin-top: 4px;
}

/* Another family member's accounts: a hairline, then their avatar and name
   above their own type groups. */
.owner-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 16px 4px 0;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  font-size: var(--fs-body);
  font-weight: 700;
}

/* Only someone else's accounts to offer (the viewer's sole account is the
   source): no hairline above the very first heading. */
.owner-heading:first-child {
  margin-top: 4px;
  padding-top: 0;
  border-top: none;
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

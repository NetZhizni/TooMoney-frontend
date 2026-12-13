<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from '../common/Modal.vue'
import IconCircle from '../common/IconCircle.vue'
import OwnerAvatar from '../common/OwnerAvatar.vue'
import { useTransactionsStore } from '../../stores/transactions'
import { useAllAccountsStore } from '../../stores/allAccounts'
import { useProfilesStore } from '../../stores/profiles'
import { useCategoriesStore } from '../../stores/categories'
import { useViewAsStore } from '../../stores/viewAs'
import { usePopupsStore } from '../../stores/popups'
import { formatMoney, fullDateLabel } from '../../utils/format'
import { TRANSFER_CATEGORY_COLOR, TRANSFER_CATEGORY_ICON } from '../../utils/transferAnalytics'
import { transferRowParts } from '../../utils/transferRow'
import { t } from '../../i18n'
import type { Profile, Transaction } from '../../types/models'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const transactions = useTransactionsStore()
const allAccounts = useAllAccountsStore()
const profiles = useProfilesStore()
const categories = useCategoriesStore()
const viewAs = useViewAsStore()
const popups = usePopupsStore()
const readOnly = computed(() => viewAs.isReadOnly)

const query = ref('')

// Stays permanently mounted — always starts from an empty search on reopen.
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) query.value = ''
  },
)

function rowMeta(tx: Transaction) {
  if (tx.type === 'transfer') {
    // Same layout as on the operations list — see OperationsDataView.vue's
    // rowMeta and utils/transferRow.ts.
    const parts = transferRowParts(tx, viewAs.effectiveUid, allAccounts.byId, profiles.byId)
    const titleAccount = parts.title.account
    const subPrefix = t(parts.subRole === 'from' ? 'transactions.form.fromAccount' : 'transactions.form.toAccount')
    // The people are shown as avatars only, but stay findable by name.
    const people = [parts.title.person, parts.sub.person, parts.sender].map((p) => p?.displayName ?? '').join(' ')
    return {
      icon: titleAccount?.icon ?? TRANSFER_CATEGORY_ICON,
      color: titleAccount?.color ?? TRANSFER_CATEGORY_COLOR,
      square: true,
      title: titleAccount?.name ?? '?',
      titlePerson: parts.title.person,
      subPrefix,
      subtitle: parts.sub.account?.name ?? '?',
      subPerson: parts.sub.person,
      amountClass: 'transfer',
      searchable: `${t('transactions.search.transferTitle').toLowerCase()} ${titleAccount?.name ?? ''} ${parts.sub.account?.name ?? ''} ${people} ${tx.note ?? ''}`,
      owner: parts.sender,
    }
  }
  const category = categories.byId(tx.categoryId)
  const sub = categories.byId(tx.subcategoryId ?? undefined)
  const account = allAccounts.byId(tx.accountId)
  const title = category ? (sub ? `${category.name} (${sub.name})` : category.name) : '—'
  return {
    icon: sub?.icon ?? category?.icon ?? 'mdiHelpCircleOutline',
    color: sub?.color ?? category?.color ?? '#9a9a9e',
    square: false,
    title,
    titlePerson: null as Profile | null,
    subPrefix: '',
    subtitle: account?.name ?? '',
    subPerson: null as Profile | null,
    amountClass: tx.type === 'expense' ? 'expense' : 'income',
    searchable: `${category?.name ?? ''} ${sub?.name ?? ''} ${account?.name ?? ''} ${tx.note ?? ''}`,
    // "All" mode mixes every family member's operations in this list —
    // badge whose it is. Outside that mode there's only ever one owner in
    // view, so it would be redundant.
    owner: viewAs.mode === 'all' ? (profiles.byId(account?.ownerId) ?? null) : null,
  }
}

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  return transactions.all
    .filter((tx) => {
      const meta = rowMeta(tx)
      if (meta.searchable.toLowerCase().includes(q)) return true
      return String(tx.amount).includes(q)
    })
    .slice(0, 60)
})

function openResult(tx: Transaction) {
  popups.openTransactionForm({ transaction: tx })
}
</script>

<template>
  <Modal :open="open" :title="t('transactions.search.title')" @close="emit('close')">
    <div class="search">
      <input
        v-model="query"
        type="text"
        class="input search-input"
        :placeholder="t('transactions.search.placeholder')"
        :aria-label="t('transactions.search.title')"
        autofocus
      />

      <p v-if="!query.trim()" class="empty">{{ t('transactions.search.hint') }}</p>
      <p v-else-if="!results.length" class="empty">{{ t('transactions.search.noResults') }}</p>

      <div v-else class="results">
        <button
          v-for="tx in results"
          :key="tx.id"
          class="row"
          :class="{ 'row--static': readOnly }"
          @click="!readOnly && openResult(tx)"
        >
          <div class="row-icon-wrap">
            <IconCircle :icon="rowMeta(tx).icon" :color="rowMeta(tx).color" :square="rowMeta(tx).square" :size="44" />
            <span v-if="rowMeta(tx).owner" class="owner-badge">
              <OwnerAvatar :profile="rowMeta(tx).owner!" :size="18" />
            </span>
          </div>
          <div class="row-text">
            <span class="row-title"
              ><OwnerAvatar v-if="rowMeta(tx).titlePerson" :profile="rowMeta(tx).titlePerson!" :size="18" inline />{{ rowMeta(tx).title }}</span
            >
            <span class="row-sub"
              ><template v-if="rowMeta(tx).subPrefix">{{ rowMeta(tx).subPrefix }}: </template
              ><OwnerAvatar v-if="rowMeta(tx).subPerson" :profile="rowMeta(tx).subPerson!" :size="16" inline />{{ rowMeta(tx).subtitle }} ·
              {{ fullDateLabel(new Date(tx.date)) }}</span
            >
          </div>
          <span class="row-amount" :class="rowMeta(tx).amountClass">
            {{ tx.type === 'expense' ? '-' : tx.type === 'income' ? '+' : '' }}{{ formatMoney(tx.amount, tx.currency, { currencyDisplay: allAccounts.byId(tx.accountId)?.currencyDisplay }) }}
          </span>
        </button>
      </div>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
.search {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.search-input {
  width: 100%;
}

.results {
  display: flex;
  flex-direction: column;
  gap: 6px;
  @include viewportHeight('max-height', 60);
  @include overflow(y);
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  background: var(--surface-2);
  border: none;
  border-radius: var(--radius-md);
  padding: 10px 12px;
  cursor: pointer;
  text-align: left;
}

.row--static {
  cursor: default;
}

/* Row content is global (styles/_content.scss) — identical to the
   operations list, so a search hit looks exactly like the operation it is. */
</style>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { liveQuery } from 'dexie'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { db } from '../../db/schema'
import { pullEntity } from '../../db/sync'
import { useAuthStore } from '../../stores/auth'
import { useProfilesStore } from '../../stores/profiles'
import { useViewAsStore } from '../../stores/viewAs'
import { useSettingsStore } from '../../stores/settings'
import { useTransactionsStore } from '../../stores/transactions'
import { computeAccountBalance } from '../../stores/accounts'
import { convertLatestOrNull, ratesRevision } from '../../db/exchangeRates'
import { useLatestRun } from '../../composables/useLatestRun'
import { useCountUp } from '../../composables/useCountUp'
import { formatMoneyApprox } from '../../utils/format'
import { t } from '../../i18n'
import type { Account, Profile, Transaction } from '../../types/models'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const authStore = useAuthStore()
const profiles = useProfilesStore()
const viewAs = useViewAsStore()
const settings = useSettingsStore()

// The family directory (profiles.all) already includes the signed-in user
// themselves — pinned to the top and labeled "Ви" instead of appearing as
// just another row. Everyone else follows in the order they joined.
const others = computed(() => profiles.all.filter((p) => p.uid !== authStore.uid))

function isSelected(uid: string): boolean {
  return viewAs.mode === 'user' ? viewAs.effectiveUid === uid : viewAs.mode === 'self' && uid === authStore.uid
}

function select(profile: Profile) {
  if (profile.uid === authStore.uid) viewAs.viewSelf()
  else viewAs.viewUser(profile.uid)
  emit('close')
}

function selectAll() {
  viewAs.viewAll()
  emit('close')
}

// Per-profile household totals — moved in from the former "Разом" tab so the
// balance breakdown lives right where you pick who to view. Whole-table
// Dexie liveQuery views (own + every other family member's
// accounts/transactions live in the same tables — see src/db/sync/pull.ts's
// pullEntity for accounts/transactions), scoped to this modal's lifetime only.
const allAccounts = ref<Account[]>([])
const allTransactions = ref<Transaction[]>([])
// Tracked separately (not a single `loaded` flag) so totals aren't computed
// off accounts alone the moment that listener fires first.
const accountsLoaded = ref(false)
const transactionsLoaded = ref(false)
const loaded = computed(() => accountsLoaded.value && transactionsLoaded.value)

let subAccounts: { unsubscribe: () => void } | null = null
let subTransactions: { unsubscribe: () => void } | null = null

onMounted(() => {
  subAccounts = liveQuery(() => db.accounts.toArray()).subscribe({
    next: (rows) => {
      allAccounts.value = rows
      accountsLoaded.value = true
    },
    error: (error) => console.error('[UserSwitcherModal] accounts liveQuery failed', error),
  })
  subTransactions = liveQuery(() => db.transactions.toArray()).subscribe({
    next: (rows) => {
      allTransactions.value = rows
      transactionsLoaded.value = true
    },
    error: (error) => console.error('[UserSwitcherModal] transactions liveQuery failed', error),
  })
  void pullEntity('accounts', { scope: 'all' })
  void pullEntity('transactions', { scope: 'all' })
})

onUnmounted(() => {
  subAccounts?.unsubscribe()
  subTransactions?.unsubscribe()
})

// This component now stays permanently mounted (see the `open` prop), so the
// mount-time pull above only ever runs once — re-pull on every open too, to
// keep showing each open with as fresh a sync as before.
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    void pullEntity('accounts', { scope: 'all' })
    void pullEntity('transactions', { scope: 'all' })
  },
)

const totalsByUid = ref(new Map<string, number>())
const grandTotal = ref(0)
// Owners with an account counted without a rate for its currency (see stores/accounts.ts's totalBalanceInBase).
const approximateUids = ref(new Set<string>())
const computing = ref(false)

// A run only commits its result if it's still the latest one when its awaits
// resolve (see useLatestRun) — without this, overlapping runs (e.g. the
// accounts and transactions listeners each firing again in quick succession)
// can interleave and the slower-finishing one wins, which looked like totals
// recalculating/flickering on their own.
const computeGuard = useLatestRun()

// An operation just deleted is only hidden for a few seconds (its "Undo"
// window, see transactions.removeWithUndo) before it leaves the table: the
// totals must not count it meanwhile.
const transactionsStore = useTransactionsStore()
const visibleTransactions = computed(() => {
  const hidden = transactionsStore.hiddenIds
  return hidden.size ? allTransactions.value.filter((tx) => !hidden.has(tx.id)) : allTransactions.value
})

watch(
  // ratesRevision: recompute once today's rates replace the stored day convertLatest started with.
  [allAccounts, visibleTransactions, () => settings.baseCurrency, () => profiles.all, ratesRevision],
  async () => {
    if (!accountsLoaded.value || !transactionsLoaded.value) return
    const run = computeGuard.start()
    computing.value = true
    const target = settings.baseCurrency
    const byOwner = new Map<string, Account[]>()
    for (const account of allAccounts.value) {
      if (!account.includeInTotal) continue
      const arr = byOwner.get(account.ownerId) ?? []
      arr.push(account)
      byOwner.set(account.ownerId, arr)
    }

    const results = new Map<string, number>()
    const approximate = new Set<string>()
    let grand = 0
    for (const [uid, accts] of byOwner) {
      let sum = 0
      for (const account of accts) {
        const related = visibleTransactions.value.filter(
          (t) => t.accountId === account.id || t.toAccountId === account.id,
        )
        const native = computeAccountBalance(account, related)
        const converted = await convertLatestOrNull(native, account.currency, target)
        if (converted == null && native !== 0) approximate.add(uid)
        sum += converted ?? native
      }
      results.set(uid, sum)
      grand += sum
    }

    if (!computeGuard.isCurrent(run)) return // a newer run started while this one was awaiting rates — discard
    totalsByUid.value = results
    approximateUids.value = approximate
    grandTotal.value = grand
    computing.value = false
  },
  { immediate: true },
)

const animatedGrandTotal = useCountUp(grandTotal)

function totalFor(uid: string): number {
  return totalsByUid.value.get(uid) ?? 0
}

/** Each profile's share of the combined household total, for the proportion bar under its row. */
function sharePct(uid: string): number {
  if (grandTotal.value <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((totalFor(uid) / grandTotal.value) * 100)))
}
</script>

<template>
  <Modal :open="open" :title="t('layout.userSwitcher.title')" @close="emit('close')">
    <div class="switcher">
      <p class="page-intro">{{ t('layout.userSwitcher.hint') }}</p>

      <div class="list">
        <button class="option-row user-row" :class="{ selected: viewAs.mode === 'all' }" @click="selectAll">
          <span class="avatar avatar-fallback all-icon">
            <MdiIcon name="mdiAccountGroup" :size="20" />
          </span>
          <span class="row-mid">
            <span class="row-top">
              <span class="name">{{ t('layout.userSwitcher.all') }}</span>
              <span class="amount" :class="{ negative: grandTotal < 0, computing }">
                {{ !loaded ? '…' : formatMoneyApprox(animatedGrandTotal ?? 0, settings.baseCurrency, approximateUids.size > 0) }}
              </span>
            </span>
          </span>
        </button>

        <button
          v-if="authStore.profile"
          class="option-row user-row"
          :class="{ selected: isSelected(authStore.profile.uid) }"
          @click="select(authStore.profile)"
        >
          <img v-if="authStore.profile.photoURL" :src="authStore.profile.photoURL" class="avatar" alt="" />
          <span v-else class="avatar avatar-fallback" :style="{ background: authStore.profile.color }">
            {{ authStore.profile.displayName.slice(0, 1) }}
          </span>
          <span class="row-mid">
            <span class="row-top">
              <span class="name">{{ authStore.profile.displayName }}</span>
              <span class="you-tag">{{ t('layout.userSwitcher.you') }}</span>
              <span class="amount" :class="{ negative: totalFor(authStore.profile.uid) < 0, computing }">
                {{ !loaded ? '…' : formatMoneyApprox(totalFor(authStore.profile.uid), settings.baseCurrency, approximateUids.has(authStore.profile.uid)) }}
              </span>
            </span>
            <span class="row-track">
              <span
                class="row-fill"
                :style="{ width: `${sharePct(authStore.profile.uid)}%`, background: authStore.profile.color }"
              />
            </span>
          </span>
        </button>

        <button v-for="p in others" :key="p.uid" class="option-row user-row" :class="{ selected: isSelected(p.uid) }" @click="select(p)">
          <img v-if="p.photoURL" :src="p.photoURL" class="avatar" alt="" />
          <span v-else class="avatar avatar-fallback" :style="{ background: p.color }">
            {{ p.displayName.slice(0, 1) }}
          </span>
          <span class="row-mid">
            <span class="row-top">
              <span class="name">{{ p.displayName }}</span>
              <span class="amount" :class="{ negative: totalFor(p.uid) < 0, computing }">
                {{ !loaded ? '…' : formatMoneyApprox(totalFor(p.uid), settings.baseCurrency, approximateUids.has(p.uid)) }}
              </span>
            </span>
            <span class="row-track">
              <span class="row-fill" :style="{ width: `${sharePct(p.uid)}%`, background: p.color }" />
            </span>
          </span>
        </button>

        <p v-if="!others.length" class="empty">{{ t('layout.userSwitcher.empty') }}</p>
      </div>

      <p class="hint swipe-hint">{{ t('layout.userSwitcher.swipeHint') }}</p>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* .page-intro, .option-row (+ .selected) and .empty are global — see DESIGN.md. */
.switcher {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* Tip for TopHeader's avatar swipe: touch screens only, where there's a finger to swipe with. */
.swipe-hint {
  display: none;
  margin-top: 0;
  text-align: center;

  @media (pointer: coarse) {
    display: block;
  }
}

.user-row {
  gap: 12px;
}

.avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

.avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--on-accent);
  font-weight: 700;
  font-size: var(--fs-body);
  text-transform: uppercase;
}

.all-icon {
  background: var(--accent);
}

.row-mid {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.row-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.name {
  min-width: 0;
  flex: 1;
  font-size: var(--fs-callout);
  font-weight: 600;
  @include lineClamp(1);
}

.you-tag {
  font-size: var(--fs-caption-sm);
  font-weight: 600;
  color: var(--text-muted);
  background: var(--surface-2);
  border-radius: var(--radius-pill);
  padding: 2px 8px;
  flex-shrink: 0;
}

.amount {
  font-size: var(--fs-body);
  font-weight: 700;
  flex-shrink: 0;
  @include transition((opacity, color));
}

.amount.negative {
  color: var(--expense);
}

.amount.computing {
  opacity: 0.55;
}

.row-track {
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.row-fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-pill);
  @include transition(width, var(--dur-base));
}
</style>


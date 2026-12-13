<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useAccountsStore } from '../../stores/accounts'
import { useSettingsStore } from '../../stores/settings'
import { useAuthStore } from '../../stores/auth'
import { useViewAsStore } from '../../stores/viewAs'
import { useProfilesStore } from '../../stores/profiles'
import { useLatestRun } from '../../composables/useLatestRun'
import { useCountUp } from '../../composables/useCountUp'
import { useVerticalSwipe, type SwipeDirection } from '../../composables/useVerticalSwipe'
import { formatMoneyApprox } from '../../utils/format'
import { stepViewAs, viewAsCycle } from '../../utils/viewAsCycle'
import { t } from '../../i18n'
import MdiIcon from '../common/MdiIcon.vue'
import CurrencyPickerModal from './CurrencyPickerModal.vue'
import SearchModal from './SearchModal.vue'
import SettingsModal from './SettingsModal.vue'
import UserSwitcherModal from './UserSwitcherModal.vue'
import SyncStatusBadge from './SyncStatusBadge.vue'

const accounts = useAccountsStore()
const settings = useSettingsStore()
const authStore = useAuthStore()
const viewAs = useViewAsStore()
const profiles = useProfilesStore()

// What the avatar button itself shows: the profile currently being browsed
// (self by default), or null in "Всі" mode where a group icon takes its place.
const avatarProfile = computed(() => (viewAs.mode === 'user' ? profiles.byId(viewAs.effectiveUid) : authStore.profile))

const totalBalance = ref<number | null>(null)
// Some account counted without a rate for its currency (see totalBalanceInBase).
const totalApproximate = ref(false)
const totalBalanceGuard = useLatestRun()
watchEffect(async () => {
  const run = totalBalanceGuard.start()
  const { total, approximate } = await accounts.totalBalanceInBase(settings.baseCurrency)
  if (!totalBalanceGuard.isCurrent(run)) return // a newer recompute started meanwhile (e.g. another profile's data arrived) — discard
  totalBalance.value = total
  totalApproximate.value = approximate
})
const animatedTotalBalance = useCountUp(totalBalance)

const showSearch = ref(false)
const showCurrencyPicker = ref(false)
const showSettings = ref(false)
const showUserSwitcher = ref(false)

// Swiping the avatar up/down steps through "View as" without opening the
// switcher, as in Google's apps. The list reads top to bottom like the
// switcher's (All, you, the others in join order), so swiping up brings in
// the next one from below and swiping down the previous one from above:
// from your own profile, a swipe down always lands on "All".
const viewAsChoices = computed(() => (authStore.uid ? viewAsCycle(authStore.uid, profiles.all.map((p) => p.uid)) : []))
// Which way the avatar slides when it changes: the swipe's direction, or a
// plain cross-fade when the switch came from the switcher or the banner.
const avatarSlide = ref<SwipeDirection | null>(null)
const avatarKey = computed(() => viewAs.effectiveUid ?? 'all')

function switchViewAsBySwipe(direction: SwipeDirection) {
  const target = stepViewAs(viewAsChoices.value, viewAs.effectiveUid, direction === 'up' ? 1 : -1)
  if (target === undefined) return // no one signed in: the avatar just springs back
  avatarSlide.value = direction
  if (target === null) viewAs.viewAll()
  else viewAs.viewUser(target)
  navigator.vibrate?.(10)
}

const {
  offset: avatarDragOffset,
  dragging: avatarDragging,
  onPointerDown: onAvatarPointerDown,
  onPointerMove: onAvatarPointerMove,
  onPointerUp: onAvatarPointerUp,
  onPointerCancel: onAvatarPointerCancel,
  consumeClick: avatarClickWasDrag,
} = useVerticalSwipe(switchViewAsBySwipe)

function onAvatarClick() {
  if (avatarClickWasDrag()) return
  showUserSwitcher.value = true
}

const viewingLabel = computed(() => {
  if (viewAs.mode === 'all') return t('layout.header.viewingAll')
  if (viewAs.mode === 'user') return avatarProfile.value?.displayName ?? t('layout.header.viewingOther')
  return null
})
</script>

<template>
  <header class="top-header">
    <div class="header-row">
      <button
        class="icon-btn avatar-btn"
        :class="{ dragging: avatarDragging }"
        :aria-label="t('layout.header.switchUserAria')"
        @click="onAvatarClick"
        @pointerdown="onAvatarPointerDown"
        @pointermove="onAvatarPointerMove"
        @pointerup="onAvatarPointerUp"
        @pointercancel="onAvatarPointerCancel"
      >
        <span class="avatar-window">
          <span class="avatar-track" :style="{ transform: `translateY(${avatarDragOffset}px)` }">
            <Transition :name="avatarSlide ? `avatar-slide-${avatarSlide}` : 'avatar-fade'" @after-enter="avatarSlide = null">
              <span :key="avatarKey" class="avatar-face">
                <MdiIcon v-if="viewAs.mode === 'all'" name="mdiAccountGroup" :size="22" />
                <img v-else-if="avatarProfile?.photoURL" :src="avatarProfile.photoURL" class="avatar-img" alt="" draggable="false" />
                <span v-else class="avatar-fallback" :style="{ background: avatarProfile?.color ?? 'var(--accent)' }">
                  {{ (avatarProfile?.displayName ?? '?').slice(0, 1) }}
                </span>
              </span>
            </Transition>
          </span>
        </span>
      </button>
      <button class="icon-btn" :aria-label="t('layout.header.settingsAria')" @click="showSettings = true">
        <MdiIcon name="mdiCogOutline" :size="26" />
      </button>
      <div class="balance-wrap">
        <button class="balance" @click="showCurrencyPicker = true">
          <span class="label">
            {{ t('layout.header.allAccounts') }}
            <MdiIcon name="mdiChevronDown" :size="13" color="var(--text-secondary)" />
          </span>
          <span class="value" :class="{ negative: (totalBalance ?? 0) < 0 }" :title="totalApproximate ? t('common.approximateTotalHint') : undefined">
            {{ totalBalance === null ? '…' : formatMoneyApprox(animatedTotalBalance ?? 0, settings.baseCurrency, totalApproximate) }}
          </span>
        </button>
      </div>
      <SyncStatusBadge />
      <button class="icon-btn" :aria-label="t('layout.header.searchAria')" @click="showSearch = true">
        <MdiIcon name="mdiMagnify" :size="24" />
      </button>
    </div>

    <button v-if="viewingLabel" class="viewing-banner" @click="viewAs.viewSelf()">
      <MdiIcon name="mdiEyeOutline" :size="14" />
      <span>{{ viewingLabel }}{{ t('layout.header.readOnlySuffix') }}</span>
      <span class="viewing-banner-back">{{ t('layout.header.backToSelf') }}</span>
    </button>
  </header>

  <CurrencyPickerModal
    :open="showCurrencyPicker"
    :selected="settings.baseCurrency"
    :title="t('layout.header.currencyModalTitle')"
    show-rates
    @close="showCurrencyPicker = false"
    @select="settings.setBaseCurrency"
  />
  <SearchModal :open="showSearch" @close="showSearch = false" />
  <SettingsModal :open="showSettings" @close="showSettings = false" />
  <UserSwitcherModal :open="showUserSwitcher" @close="showUserSwitcher = false" />
</template>

<style lang="scss" scoped>
.top-header {
  background: var(--page-bg);
  padding: 14px 12px 10px;
  z-index: 30;
}

.header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.icon-btn:active {
  transform: scale(0.88);
}

.avatar-btn {
  position: relative;
  padding: 0;
  overflow: hidden;
  /* The swipe gesture (useVerticalSwipe) owns vertical drags here: no page
     scroll, no pull-to-refresh, no text selection or iOS image callout. */
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

/* Once a press turns into a swipe, drop the pressed shrink so only the face moves. */
.avatar-btn.dragging:active {
  transform: none;
}

/* The circle is a window onto a vertical strip of faces: the track follows
   the finger, and each face slides in or out of it as "View as" changes.
   The window doesn't move, so its clip-path holds the circle still; it also
   clips where Safari's overflow + border-radius misses transformed children. */
.avatar-window {
  position: absolute;
  inset: 0;
  clip-path: circle(50%);
}

.avatar-track {
  position: absolute;
  inset: 0;
  @include transition(transform, var(--dur-base));
}

.avatar-btn.dragging .avatar-track {
  transition: none;
}

.avatar-face {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-slide-up-enter-active,
.avatar-slide-up-leave-active,
.avatar-slide-down-enter-active,
.avatar-slide-down-leave-active {
  @include transition(transform, var(--dur-base));
}

.avatar-slide-up-enter-from,
.avatar-slide-down-leave-to {
  transform: translateY(100%);
}

.avatar-slide-up-leave-to,
.avatar-slide-down-enter-from {
  transform: translateY(-100%);
}

.avatar-fade-enter-active,
.avatar-fade-leave-active {
  @include transition(opacity);
}

.avatar-fade-enter-from,
.avatar-fade-leave-to {
  opacity: 0;
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
}

.avatar-fallback {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--on-accent);
  font-weight: 700;
  font-size: var(--fs-callout);
  text-transform: uppercase;
}

.viewing-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  margin-top: 10px;
  padding: 6px 10px;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--fs-caption);
  font-weight: 600;
  cursor: pointer;
}

.viewing-banner-back {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.balance-wrap {
  flex: 1;
  min-width: 0;
}

.balance {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  border: none;
  background: none;
  cursor: pointer;
  padding: 2px 6px;
  width: 100%;
  min-width: 0;
  @include transition(transform);
}

.balance:active {
  transform: scale(0.96);
}

.balance .label {
  font-size: var(--fs-caption);
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
}

.balance .value {
  font-size: var(--fs-headline);
  font-weight: 700;
  max-width: 100%;
  @include lineClamp(1);
}

.balance .value.negative {
  color: var(--expense);
}
</style>

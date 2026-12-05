<script setup lang="ts">
import type { Profile } from '../../types/models'

/**
 * Small round "whose is this" badge — an account/transaction's owner, shown
 * only in "view as all" (see stores/viewAs.ts) where rows from every family
 * member are mixed together and would otherwise be unattributable. Meant to
 * overlay the corner of an IconCircle, the same way the sync "pending" badge
 * does. `inline` instead sets it in a line of text, in front of a name (a
 * transfer row's other-member account), without the overlay ring.
 */
const props = withDefaults(defineProps<{ profile: Profile; size?: number; inline?: boolean }>(), { size: 18, inline: false })
</script>

<template>
  <img
    v-if="profile.photoURL"
    :src="profile.photoURL"
    class="owner-avatar"
    :class="{ 'owner-avatar--inline': inline }"
    :style="{ width: `${props.size}px`, height: `${props.size}px` }"
    :alt="profile.displayName"
    :title="profile.displayName"
  />
  <span
    v-else
    class="owner-avatar owner-avatar-fallback"
    :class="{ 'owner-avatar--inline': inline }"
    :style="{ width: `${props.size}px`, height: `${props.size}px`, background: profile.color, fontSize: `${Math.round(props.size * 0.5)}px` }"
    :title="profile.displayName"
  >{{ profile.displayName.slice(0, 1) }}</span>
</template>

<style scoped>
.owner-avatar {
  display: block;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  border: 2px solid var(--surface);
  box-sizing: border-box;
}

.owner-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--on-accent);
  font-weight: 700;
  line-height: 1;
  text-transform: uppercase;
}

.owner-avatar--inline {
  display: inline-block;
  vertical-align: middle;
  border: none;
  margin: 0 4px 2px 0;
}

.owner-avatar-fallback.owner-avatar--inline {
  display: inline-flex;
}
</style>

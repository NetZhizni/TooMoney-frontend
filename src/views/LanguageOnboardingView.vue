<script setup lang="ts">
import { ref } from 'vue'
import MdiIcon from '../components/common/MdiIcon.vue'
import { setLocaleSetting, locale, LOCALES, LOCALE_NAMES, localeFlagUrl, tFor } from '../i18n'
import type { Locale } from '../i18n'

/**
 * The very first thing shown on a brand-new device — before ServerSetupView,
 * before sign-in, before anything else — so every screen that follows
 * already renders in the right language. Gated in App.vue by
 * `needsLanguageChoice` (backed by `hasChosenLocale()`, see i18n/locale.ts):
 * shown once on a fresh device, and again any time ServerSetupView.vue's
 * "back to language" link sets that ref back to true.
 *
 * Tapping a row only *previews* that language — every string on this screen
 * (including this row's own label) re-renders live via `tFor(previewLocale,
 * key)` instead of the fixed `t()` most of the app uses, so someone who
 * can't read the currently-active language can still tell what they just
 * picked. Nothing is persisted until "Продовжити"/confirm is pressed, which
 * calls `setLocaleSetting` — same as changing it later in Settings — and
 * emits `confirmed` so App.vue closes this screen (setLocaleSetting itself
 * no longer reloads the page — see its own doc comment).
 */
const emit = defineEmits<{ confirmed: [] }>()

// Currently active locale first (what a "back" visit already has chosen —
// on a genuinely first visit this already equals the detected browser
// language, since `locale` itself falls back to `detectLocale()` before any
// choice is ever made). A STABLE order computed once, so rows never
// reshuffle as the user taps around; only the checkmark/highlight moves.
const priorityLocale = locale.value
const orderedLocales: Locale[] = [priorityLocale, ...LOCALES.filter((loc) => loc !== priorityLocale)]

const previewLocale = ref<Locale>(priorityLocale)

function tp(key: Parameters<typeof tFor>[1]): string {
  return tFor(previewLocale.value, key)
}

function choose(loc: Locale) {
  previewLocale.value = loc
}

function confirm() {
  setLocaleSetting(previewLocale.value)
  emit('confirmed')
}
</script>

<template>
  <div class="auth-shell">
    <div class="auth-card">
      <MdiIcon name="mdiWeb" :size="44" color="var(--accent)" />
      <h1>{{ tp('languageOnboarding.title') }}</h1>
      <p class="auth-lead">{{ tp('languageOnboarding.hint') }}</p>

      <div class="auth-list lang-list">
        <button
          v-for="loc in orderedLocales"
          :key="loc"
          type="button"
          class="option-row"
          :class="{ selected: loc === previewLocale }"
          @click="choose(loc)"
        >
          <img :src="localeFlagUrl(loc)" class="flag" :alt="LOCALE_NAMES[loc]" width="28" height="28" loading="lazy" />
          <span class="option-label">{{ LOCALE_NAMES[loc] }}</span>
          <MdiIcon v-if="loc === previewLocale" name="mdiCheck" :size="18" color="var(--accent)" />
        </button>
      </div>

      <button type="button" class="btn btn-primary btn-block" @click="confirm">
        {{ tp('languageOnboarding.confirmButton') }}
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
/* Layout comes from the shared setup-flow primitives (.auth-*, styles/_auth.scss);
   rows are the global .option-row. */
.lang-list {
  max-height: min(48vh, 380px);
}

.flag {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px var(--border);
}
</style>


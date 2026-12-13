<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { useFavoriteCurrenciesStore } from '../../stores/favoriteCurrencies'
import { COMMON_CURRENCIES, currencyLabel } from '../../utils/currencies'
import { crossRate, ratesRevision, resolveLatestDatedSnapshot, type DatedSnapshot } from '../../db/exchangeRates'
import { dateFromKey, dayMonthLong, formatRate, rateUnit } from '../../utils/format'
import { t } from '../../i18n'

// Generic currency picker — search + starred favorites on top. Originally
// only the base-currency picker behind SettingsModal's "Показувати суми
// в…"; now also reused for any other "pick one currency" field (account
// currency, category currency, ...) via `selected`/`select` instead of
// reading/writing settings.baseCurrency directly — the caller owns what the
// chosen currency actually means.
const favorites = useFavoriteCurrenciesStore()
// `top`: opened from inside another `top` Modal (TransactionFormModal.vue's
// currency chips) — see Modal.vue's own `top`; without it this would open
// underneath that form instead of over it.
// `showRates`: under each currency, its latest rate against `selected`
// ("1 € = 47,1234 ₴"), for the base-currency picker, where `selected` is what
// every total is converted into. A picker whose `selected` means something
// else (an account's currency) leaves it off.
const props = defineProps<{ open: boolean; selected: string; title?: string; hint?: string; top?: boolean; showRates?: boolean }>()
const emit = defineEmits<{ close: []; select: [string] }>()

const query = ref('')

// Stays permanently mounted — always starts from an empty search on reopen.
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) query.value = ''
  },
)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return COMMON_CURRENCIES
  return COMMON_CURRENCIES.filter((c) => c.code.toLowerCase().includes(q) || currencyLabel(c.code).toLowerCase().includes(q))
})

// Favorites keep the picker usable now that the list runs to 40 currencies —
// starred ones surface at the top instead of the user hunting alphabetically.
const favoriteList = computed(() => filtered.value.filter((c) => favorites.isFavorite(c.code)))
const otherList = computed(() => filtered.value.filter((c) => !favorites.isFavorite(c.code)))

// The same rates the totals are converted at (see resolveLatestSnapshot): the
// newest day on the device at once, today's when it arrives (ratesRevision).
const snapshot = shallowRef<DatedSnapshot | null>(null)
let loadId = 0
watch(
  [() => props.open && props.showRates, ratesRevision],
  async ([wanted]) => {
    if (!wanted) return
    const id = ++loadId
    const loaded = await resolveLatestDatedSnapshot()
    if (id === loadId) snapshot.value = loaded
  },
  { immediate: true },
)

// Per currency; none for `selected` itself, nor for one the snapshot doesn't
// quote (never a 1:1 stand-in).
const rateTexts = computed(() => {
  const texts = new Map<string, string>()
  const rates = snapshot.value?.rates
  if (!props.showRates || !rates) return texts
  for (const { code } of COMMON_CURRENCIES) {
    if (code === props.selected) continue
    const rate = crossRate(rates, code, props.selected)
    if (rate != null) texts.set(code, formatRate(rate, code, props.selected, rateUnit(rate)))
  }
  return texts
})

// Which day they're for: offline, or before the day's rates are published, an earlier one.
const ratesDate = computed(() =>
  snapshot.value && rateTexts.value.size ? t('currencyPicker.ratesAsOf', { date: dayMonthLong(dateFromKey(snapshot.value.day)) }) : '',
)

function choose(code: string) {
  emit('select', code)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="title ?? t('currencyPicker.title')" :top="top" @close="emit('close')">
    <div class="currency-picker">
      <input v-model="query" type="text" :placeholder="t('currencyPicker.search')" :aria-label="t('currencyPicker.search')" class="input search" />
      <p v-if="ratesDate" class="hint rates-date">{{ ratesDate }}</p>

      <div class="currency-list">
        <template v-if="favoriteList.length">
          <p class="group-label">{{ t('currencyPicker.favorites') }}</p>
          <div
            v-for="c in favoriteList"
            :key="c.code"
            class="option-row"
            :class="{ selected: c.code === selected }"
            role="button"
            tabindex="0"
            @click="choose(c.code)"
            @keydown.enter="choose(c.code)"
          >
            <button class="star" :aria-label="t('currencyPicker.removeFavorite')" @click.stop="favorites.toggle(c.code)">
              <MdiIcon name="mdiStar" :size="18" color="var(--accent)" />
            </button>
            <span class="option-text">
              <span class="option-label">{{ currencyLabel(c.code) }}</span>
              <span v-if="rateTexts.has(c.code)" class="option-sub rate">{{ rateTexts.get(c.code) }}</span>
            </span>
            <MdiIcon v-if="c.code === selected" name="mdiCheck" :size="18" color="var(--accent)" />
          </div>
        </template>

        <p class="group-label">{{ favoriteList.length ? t('currencyPicker.allCurrencies') : t('currencyPicker.currencies') }}</p>
        <div
          v-for="c in otherList"
          :key="c.code"
          class="option-row"
          :class="{ selected: c.code === selected }"
          role="button"
          tabindex="0"
          @click="choose(c.code)"
          @keydown.enter="choose(c.code)"
        >
          <button class="star" :aria-label="t('currencyPicker.addFavorite')" @click.stop="favorites.toggle(c.code)">
            <MdiIcon name="mdiStarOutline" :size="18" color="var(--text-muted)" />
          </button>
          <span class="option-text">
            <span class="option-label">{{ currencyLabel(c.code) }}</span>
            <span v-if="rateTexts.has(c.code)" class="option-sub rate">{{ rateTexts.get(c.code) }}</span>
          </span>
          <MdiIcon v-if="c.code === selected" name="mdiCheck" :size="18" color="var(--accent)" />
        </div>
        <p v-if="!filtered.length" class="empty">{{ t('currencyPicker.notFound') }}</p>

        <p v-if="hint" class="hint footer-hint">{{ hint }}</p>
      </div>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* .input, .group-label, .option-row / .option-label / .option-sub, .empty
   and .hint are global — see DESIGN.md. */
/* The search box, then the list. */
.currency-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.search {
  width: 100%;
}

.rates-date {
  margin: 0 4px;
}

/* The name, and the rate under it (showRates). */
.option-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rate {
  font-variant-numeric: tabular-nums;
}

.group-label:first-of-type {
  margin-top: 4px;
}

.star {
  border: none;
  background: none;
  padding: 4px;
  margin: -4px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.footer-hint {
  border-top: 1px solid var(--border);
  padding: 10px 8px 0;
  margin-top: 8px;
}
</style>


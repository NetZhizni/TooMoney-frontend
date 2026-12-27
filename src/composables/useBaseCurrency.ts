import { computed, reactive, ref } from 'vue'
import { useSettingsStore } from '../stores/settings'
import {
  crossRate,
  peekSnapshot,
  ratesRevision,
  resolveLatestSnapshot,
  resolveSnapshot,
  snapshotKey,
  type RateSnapshot,
} from '../db/exchangeRates'

/** How long newly arrived rate snapshots wait to be applied together, while more are still loading — see useBaseCurrency. */
const FLUSH_DELAY_MS = 250

/**
 * Live "native amount → current base currency" conversion for anywhere that
 * needs to compare or sum amounts recorded in different currencies (Overview
 * totals, Categories' ring/headline totals, Operations' day-total and amount
 * filter). Converts at the rate of the day passed as `when` — an operation's
 * own date, so a past period's statistics keep the value they had then —
 * or at today's rate when `when` is left out (a balance's or a budget's
 * current value). There's no stored rate or converted amount on any record
 * (see types/models.ts): this is computed on read.
 *
 * Only the days actually asked for get loaded — in practice the displayed
 * period's operations that have no exact recorded figure in the base
 * currency (see utils/transactionAmounts.ts's signedAmountInCurrency). A
 * day's snapshot converts between any two currencies (see
 * db/exchangeRates.ts), so switching the base currency never waits on a
 * fetch once a day is loaded.
 *
 * `toBase()` is synchronous and reactive rather than async: it returns its
 * best guess immediately and kicks off a background load that, once
 * resolved, re-runs any `computed()` that called it. Until a day's rates are
 * in, that day converts at today's rate (close enough for the moment it
 * takes to arrive), and 1:1 only while today's are missing too. Today's
 * come from the newest day stored on the device until today's own arrive
 * (see db/exchangeRates.ts's resolveLatestSnapshot). Arrivals
 * are applied in batches (see FLUSH_DELAY_MS), so a year's worth of days
 * loading one by one re-renders a handful of times rather than once per day.
 */
export function useBaseCurrency() {
  const settings = useSettingsStore()
  const code = computed(() => settings.baseCurrency)
  // Snapshots this instance has received, by snapshotKey — a plain Map, not
  // a reactive one (hundreds of them would make every lookup a proxy read);
  // `version` is what computeds actually track, bumped once per batch.
  const snapshots = new Map<string, RateSnapshot>()
  const requested = new Set<string>()
  // Days whose load finished with nothing: no snapshot on the device at all.
  const unavailable = new Set<string>()
  const version = ref(0)
  let loading = 0
  let flushTimer: ReturnType<typeof setTimeout> | null = null

  // Currency pairs converted at face value for want of any rate — offline on
  // a new device, or a currency the rates API doesn't quote. Not reactive
  // itself (convert runs inside computeds, which mustn't write state); a
  // newly noted pair bumps `missingVersion` from a microtask instead, and
  // `approximate` follows that. Cleared on every flush: whatever is still
  // missing is noted again as the computeds re-run with the new rates.
  const missingPairs = new Set<string>()
  const missingVersion = ref(0)

  function noteMissing(from: string, to: string) {
    const pair = `${from}>${to}`
    if (missingPairs.has(pair)) return
    missingPairs.add(pair)
    queueMicrotask(() => missingVersion.value++)
  }

  function flush() {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    missingPairs.clear()
    missingVersion.value++
    version.value++
  }

  function onLoaded() {
    loading--
    if (loading === 0) flush()
    else if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_DELAY_MS)
  }

  /** The snapshot for `key` if it's here yet — otherwise starts loading it (once per instance) and returns undefined. */
  function snapshotFor(key: string, todayKey: string): RateSnapshot | undefined {
    // The day's own snapshot first: the one kept here may be another day's
    // that stood in for it (today's, see resolveLatestSnapshot; or the
    // nearest stored, for a day the API skipped).
    const known = peekSnapshot(key) ?? snapshots.get(key)
    if (known) {
      snapshots.set(key, known)
      return known
    }
    if (!requested.has(key)) {
      requested.add(key)
      loading++
      const load = key === todayKey ? resolveLatestSnapshot() : resolveSnapshot(key)
      load
        .then((snapshot) => {
          if (snapshot) snapshots.set(key, snapshot)
          else unavailable.add(key)
        })
        .catch(() => {})
        .finally(onLoaded)
    }
    return undefined
  }

  /**
   * `amount` in `from` → its equivalent in `to`, at `when`'s day rate
   * (today's if omitted) — same loading and fallbacks as toBase, for
   * converting between two arbitrary currencies (a budget set in a currency
   * no longer shown — see utils/budget.ts's budgetAmountIn).
   */
  function convert(amount: number, from: string, to: string, when?: number): number {
    if (from === to) return amount
    void version.value // re-run the caller once newly loaded snapshots are applied
    void ratesRevision.value // ...and once today's own rates replace the stored day standing in for them
    const todayKey = snapshotKey(Date.now())
    const key = when == null ? todayKey : snapshotKey(when)
    const snapshot = snapshotFor(key, todayKey) ?? (key === todayKey ? undefined : snapshotFor(todayKey, todayKey))
    const rate = snapshot ? crossRate(snapshot, from, to) : null
    if (rate != null) return amount * rate
    // At face value — while the day is still loading, a moment's guess; once
    // it's clear there's no rate (none stored, or the pair isn't quoted),
    // whatever total this goes into is marked approximate.
    if (snapshot || (unavailable.has(key) && unavailable.has(todayKey))) noteMissing(from, to)
    return amount
  }

  /**
   * Units of `to` per unit of `from` on `when`'s day, or null while that
   * day's rates are loading and when there are none: for a figure about the
   * rate itself (how far a deal was from it), which a stand-in from another
   * day, let alone 1:1, would make wrong rather than rough.
   */
  function rateOn(from: string, to: string, when: number): number | null {
    if (from === to) return 1
    void version.value
    void ratesRevision.value
    const snapshot = snapshotFor(snapshotKey(when), snapshotKey(Date.now()))
    return snapshot ? crossRate(snapshot, from, to) : null
  }

  /** `amount` in `currency` → its equivalent in the current base currency, at `when`'s day rate (today's if omitted). */
  function toBase(amount: number, currency: string, when?: number): number {
    return convert(amount, currency, code.value, when)
  }

  /** Whether some amount this instance converted had no rate to go on and was counted at face value — totals built from it are shown with "≈" (see utils/format.ts's formatMoneyApprox). */
  const approximate = computed(() => {
    void missingVersion.value
    return missingPairs.size > 0
  })

  return reactive({ code, toBase, convert, rateOn, approximate })
}

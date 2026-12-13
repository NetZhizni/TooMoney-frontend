import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { startOfMonth, endOfMonth, startOfDay, endOfDay, startOfWeek, endOfWeek } from '../utils/format'
import type { MessageKey } from '../i18n'

export type PeriodGranularity = 'day' | 'week' | 'month' | 'year' | 'all'

/** Which `t()` key labels each granularity — single source for `PeriodPickerPopover.vue`'s option list. */
export const PERIOD_GRANULARITY_LABEL_KEY: Record<PeriodGranularity, MessageKey> = {
  day: 'period.granularity.day',
  week: 'period.granularity.week',
  month: 'period.granularity.month',
  year: 'period.granularity.year',
  all: 'period.granularity.all',
}

/** "Current period" shortcut label per granularity (e.g. "This month") — `all` has no such shortcut. */
export const PERIOD_TODAY_LABEL_KEY: Record<Exclude<PeriodGranularity, 'all'>, MessageKey> = {
  day: 'period.today.day',
  week: 'period.today.week',
  month: 'period.today.month',
  year: 'period.today.year',
}

/** Totals-row label per granularity — wording differs from `PERIOD_GRANULARITY_LABEL_KEY` for `all` ("All time" vs "All"). */
export const PERIOD_TOTAL_LABEL_KEY: Record<PeriodGranularity, MessageKey> = {
  day: 'period.total.day',
  week: 'period.total.week',
  month: 'period.total.month',
  year: 'period.total.year',
  all: 'period.total.all',
}

function addDays(ts: number, days: number): number {
  const d = new Date(ts)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

/**
 * Bounds of the calendar period right before the given one — exactly what
 * `prev()` would show (previous day/week/month/year), or `null` for 'all'.
 * Not "the same number of ms earlier": months differ in length (31 days before
 * 1 Oct is 31 Aug, not 1 Sep) and DST days are 23/25 h long, so a fixed-span
 * shift drags a neighbouring day into the comparison.
 */
export function previousPeriodRange(
  granularity: PeriodGranularity,
  year: number,
  month: number,
  anchor: number,
): { start: number; end: number } | null {
  switch (granularity) {
    case 'day': {
      const a = addDays(anchor, -1)
      return { start: startOfDay(a), end: endOfDay(a) }
    }
    case 'week': {
      const a = addDays(anchor, -7)
      return { start: startOfWeek(a), end: endOfWeek(a) }
    }
    case 'month': {
      const y = month === 0 ? year - 1 : year
      const m = month === 0 ? 11 : month - 1
      return { start: startOfMonth(y, m), end: endOfMonth(y, m) }
    }
    case 'year':
      return {
        start: new Date(year - 1, 0, 1, 0, 0, 0, 0).getTime(),
        end: new Date(year - 1, 11, 31, 23, 59, 59, 999).getTime(),
      }
    case 'all':
      return null
  }
}

export const usePeriodStore = defineStore('period', () => {
  const now = new Date()
  const year = ref(now.getFullYear())
  const month = ref(now.getMonth()) // 0-11, only meaningful for granularity==='month'
  const anchor = ref(startOfDay(now.getTime())) // reference day, only meaningful for 'day'/'week'
  const granularity = ref<PeriodGranularity>('month')

  const start = computed(() => {
    switch (granularity.value) {
      case 'day':
        return startOfDay(anchor.value)
      case 'week':
        return startOfWeek(anchor.value)
      case 'month':
        return startOfMonth(year.value, month.value)
      case 'year':
        return new Date(year.value, 0, 1, 0, 0, 0, 0).getTime()
      case 'all':
        return Number.NEGATIVE_INFINITY
    }
  })

  const end = computed(() => {
    switch (granularity.value) {
      case 'day':
        return endOfDay(anchor.value)
      case 'week':
        return endOfWeek(anchor.value)
      case 'month':
        return endOfMonth(year.value, month.value)
      case 'year':
        return new Date(year.value, 11, 31, 23, 59, 59, 999).getTime()
      case 'all':
        return Number.POSITIVE_INFINITY
    }
  })

  /** The period `prev()` would switch to — see previousPeriodRange. */
  const previousRange = computed(() => previousPeriodRange(granularity.value, year.value, month.value, anchor.value))

  function next() {
    switch (granularity.value) {
      case 'day':
        anchor.value = addDays(anchor.value, 1)
        break
      case 'week':
        anchor.value = addDays(anchor.value, 7)
        break
      case 'month':
        if (month.value === 11) {
          month.value = 0
          year.value++
        } else {
          month.value++
        }
        break
      case 'year':
        year.value++
        break
      case 'all':
        break
    }
  }

  function prev() {
    switch (granularity.value) {
      case 'day':
        anchor.value = addDays(anchor.value, -1)
        break
      case 'week':
        anchor.value = addDays(anchor.value, -7)
        break
      case 'month':
        if (month.value === 0) {
          month.value = 11
          year.value--
        } else {
          month.value--
        }
        break
      case 'year':
        year.value--
        break
      case 'all':
        break
    }
  }

  /** Jump to a specific month (used by the month picker) — always switches granularity to 'month'. */
  function set(y: number, m: number) {
    year.value = y
    month.value = m
    granularity.value = 'month'
  }

  /** Jump to a specific year (used by the year picker) — switches granularity to 'year'. */
  function setYear(y: number) {
    year.value = y
    granularity.value = 'year'
  }

  /** Jump to whichever day/week contains `ts` — used by the day/week date pickers. */
  function setDay(ts: number) {
    anchor.value = startOfDay(ts)
    granularity.value = 'day'
  }
  function setWeek(ts: number) {
    anchor.value = startOfDay(ts)
    granularity.value = 'week'
  }

  /** Switching granularity always snaps to "now" in the new granularity — least surprising default. */
  function setGranularity(g: PeriodGranularity) {
    granularity.value = g
    const today = new Date()
    if (g === 'day' || g === 'week') anchor.value = startOfDay(today.getTime())
    else if (g === 'month') {
      year.value = today.getFullYear()
      month.value = today.getMonth()
    } else if (g === 'year') {
      year.value = today.getFullYear()
    }
  }

  const isCurrentPeriod = computed(() => {
    const today = new Date()
    switch (granularity.value) {
      case 'day':
        return startOfDay(anchor.value) === startOfDay(today.getTime())
      case 'week':
        return startOfWeek(anchor.value) === startOfWeek(today.getTime())
      case 'month':
        return year.value === today.getFullYear() && month.value === today.getMonth()
      case 'year':
        return year.value === today.getFullYear()
      case 'all':
        return true
    }
  })

  function goToToday() {
    setGranularity(granularity.value)
  }

  /**
   * Which way `goToToday()` would move the period if called right now —
   * 'next' when today's period lies ahead of the one currently shown, 'prev'
   * when it lies behind, `null` when already on today's period (matches
   * `isCurrentPeriod`, so there'd be nothing to animate). Used by
   * BottomNav.vue/SideNav.vue to run the exact same slide transition as the
   * chevrons/swipe when double-tapping the active tab jumps back to today —
   * see `usePeriodTransition.ts`. Pure: doesn't touch any state itself.
   */
  function directionToToday(): 'next' | 'prev' | null {
    if (isCurrentPeriod.value) return null
    const today = new Date()
    switch (granularity.value) {
      case 'day':
      case 'week':
        return startOfDay(today.getTime()) > anchor.value ? 'next' : 'prev'
      case 'month':
        return today.getFullYear() * 12 + today.getMonth() > year.value * 12 + month.value
          ? 'next'
          : 'prev'
      case 'year':
        return today.getFullYear() > year.value ? 'next' : 'prev'
      case 'all':
        return null
    }
  }

  /**
   * Show the period of the current granularity that contains `ts` (the day,
   * week, month or year it falls in); 'all' already contains it. Used to jump
   * to a just-saved operation dated outside the period on screen.
   */
  function goToDate(ts: number) {
    const d = new Date(ts)
    if (granularity.value === 'day') setDay(ts)
    else if (granularity.value === 'week') setWeek(ts)
    else if (granularity.value === 'month') set(d.getFullYear(), d.getMonth())
    else if (granularity.value === 'year') setYear(d.getFullYear())
  }

  /**
   * Which way `goToDate(ts)` would move the period: 'prev' when `ts` is before
   * the period shown, 'next' when after, `null` when it is already inside it
   * (always for 'all'). Pure, like directionToToday.
   */
  function directionTo(ts: number): 'next' | 'prev' | null {
    if (granularity.value === 'all') return null
    if (ts < start.value) return 'prev'
    if (ts > end.value) return 'next'
    return null
  }

  return {
    year,
    month,
    anchor,
    granularity,
    start,
    end,
    previousRange,
    next,
    prev,
    set,
    setYear,
    setDay,
    setWeek,
    setGranularity,
    isCurrentPeriod,
    goToToday,
    directionToToday,
    goToDate,
    directionTo,
  }
})

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  usePeriodStore,
  PERIOD_GRANULARITY_LABEL_KEY,
  PERIOD_TODAY_LABEL_KEY,
  type PeriodGranularity,
} from '../../stores/period'
import { MONTHS, MONTHS_SHORT, WEEKDAYS_SHORT, startOfDay, startOfWeek } from '../../utils/format'
import { monthWeeks, type CalendarDay } from '../../utils/calendarGrid'
import { periodLabel } from '../../utils/periodLabel'
import { t } from '../../i18n'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import Segmented from '../common/Segmented.vue'

const period = usePeriodStore()
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

// Nothing here touches the store until "Підтвердити": tabs, paging and taps
// only move this draft, so the page behind doesn't re-filter on every tap,
// and closing the sheet any other way drops the draft. One draft day stands
// for the whole choice — that day, the week it falls in, its month or its
// year, by the draft granularity — so switching tabs keeps the same moment
// selected (March 2025 on "Місяць" is 2025 on "Рік").
const draftGranularity = ref<PeriodGranularity>(period.granularity)
const draftDay = ref(startOfDay(Date.now()))
// Refreshed on every open, so a sheet reopened after midnight marks the right day.
const today = ref(startOfDay(Date.now()))

// Where each tab's grid is paged to, apart from what's selected in it.
const calYear = ref(0)
const calMonth = ref(0)
const monthPageYear = ref(0)
const yearPageStart = ref(0)
const YEARS_PER_PAGE = 12

/** The draft day that stands for a month: today in this month, else its 1st. */
function monthDay(y: number, m: number): number {
  const now = new Date(today.value)
  return y === now.getFullYear() && m === now.getMonth() ? today.value : new Date(y, m, 1).getTime()
}

function draftFromStore(): number {
  switch (period.granularity) {
    case 'day':
    case 'week':
      return startOfDay(period.anchor)
    case 'month':
      return monthDay(period.year, period.month)
    case 'year':
      return period.year === new Date(today.value).getFullYear() ? today.value : new Date(period.year, 0, 1).getTime()
    case 'all':
      return today.value
  }
}

const draft = computed(() => {
  const d = new Date(draftDay.value)
  return { year: d.getFullYear(), month: d.getMonth(), anchor: draftDay.value }
})

/** Pages every grid to the draft, so its selection is in view. */
function pageToDraft() {
  calYear.value = draft.value.year
  calMonth.value = draft.value.month
  monthPageYear.value = draft.value.year
  yearPageStart.value = Math.floor(draft.value.year / YEARS_PER_PAGE) * YEARS_PER_PAGE
}

// The sheet stays mounted, so every open starts over from the applied period.
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    today.value = startOfDay(Date.now())
    draftGranularity.value = period.granularity
    draftDay.value = draftFromStore()
    pageToDraft()
  },
  { immediate: true },
)

const GRANULARITY_OPTIONS: PeriodGranularity[] = ['day', 'week', 'month', 'year', 'all']
const granularitySegmentOptions = computed(() =>
  GRANULARITY_OPTIONS.map((g) => ({ value: g, label: t(PERIOD_GRANULARITY_LABEL_KEY[g]) })),
)

function chooseGranularity(g: PeriodGranularity) {
  draftGranularity.value = g
  pageToDraft()
}

// ---------- Day / week: the calendar ----------
const isWeek = computed(() => draftGranularity.value === 'week')
// WEEKDAYS_SHORT is Sunday-first (index = Date#getDay()); the calendar is Monday-first.
const weekdayLabels = computed(() => [...WEEKDAYS_SHORT.slice(1), WEEKDAYS_SHORT[0]])
const weeks = computed(() => monthWeeks(calYear.value, calMonth.value))
const draftWeekStart = computed(() => startOfWeek(draftDay.value))

function shiftCalMonth(delta: number) {
  const d = new Date(calYear.value, calMonth.value + delta, 1)
  calYear.value = d.getFullYear()
  calMonth.value = d.getMonth()
}

function pickDay(day: CalendarDay) {
  draftDay.value = day.ts
  // A neighbouring month's day: follow it, so the selection stays in view.
  if (day.otherMonth) pageToDraft()
}

// A week is kept as one of its days in the shown month (not its Monday,
// which may be in the month before), so "Місяць" then shows that month.
function pickWeek(week: CalendarDay[]) {
  draftDay.value = (week.find((d) => !d.otherMonth) ?? week[0]).ts
}

function weekLabel(week: CalendarDay[]): string {
  return periodLabel('week', { year: 0, month: 0, anchor: week[0].ts }, { withYear: true })
}

// ---------- Month / year grids ----------
const todayYear = computed(() => new Date(today.value).getFullYear())
const todayMonth = computed(() => new Date(today.value).getMonth())

function pickMonth(m: number) {
  draftDay.value = monthDay(monthPageYear.value, m)
}

function pickYear(y: number) {
  draftDay.value = monthDay(y, draft.value.month)
}

const yearPage = computed(() => Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPageStart.value + i))

// ---------- Footer ----------
const summary = computed(() => periodLabel(draftGranularity.value, draft.value, { withYear: true }))

// The button reads "Сьогодні" on every tab (like a calendar app's Today):
// the precise "Поточний місяць"/"Цей тиждень" is too long to share a line
// with "Підтвердити" on a 320px phone, so the row would wrap on some tabs and
// the sheet would change height again. The precise name is its tooltip.
const todayButtonTitle = computed(() =>
  draftGranularity.value === 'all' ? null : t(PERIOD_TODAY_LABEL_KEY[draftGranularity.value]),
)

const draftIsToday = computed(() => {
  const d = draft.value
  switch (draftGranularity.value) {
    case 'day':
      return draftDay.value === today.value
    case 'week':
      return draftWeekStart.value === startOfWeek(today.value)
    case 'month':
      return d.year === todayYear.value && d.month === todayMonth.value
    case 'year':
      return d.year === todayYear.value
    case 'all':
      return true
  }
})

function goToToday() {
  draftDay.value = today.value
  pageToDraft()
}

function confirm() {
  const d = draft.value
  switch (draftGranularity.value) {
    case 'day':
      period.setDay(d.anchor)
      break
    case 'week':
      period.setWeek(d.anchor)
      break
    case 'month':
      period.set(d.year, d.month)
      break
    case 'year':
      period.setYear(d.year)
      break
    case 'all':
      period.setGranularity('all')
      break
  }
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="t('layout.periodPicker.title')" @close="emit('close')">
    <div class="picker">
      <!-- The slot below is Segmented's sliding panel: each tab's grid slides in
           from its side. Every panel is the same fixed height, so the sheet
           never resizes as you switch. -->
      <Segmented
        :model-value="draftGranularity"
        :options="granularitySegmentOptions"
        @update:model-value="(v) => chooseGranularity(v as PeriodGranularity)"
      >
        <div class="stage">
          <template v-if="draftGranularity === 'day' || draftGranularity === 'week'">
            <div class="stage-head">
              <button type="button" class="stage-nav" :aria-label="t('transactions.dateModal.prevMonth')" @click="shiftCalMonth(-1)">
                <MdiIcon name="mdiChevronLeft" :size="22" />
              </button>
              <span class="stage-title stage-title--month">{{ MONTHS[calMonth] }} {{ calYear }}</span>
              <button type="button" class="stage-nav" :aria-label="t('transactions.dateModal.nextMonth')" @click="shiftCalMonth(1)">
                <MdiIcon name="mdiChevronRight" :size="22" />
              </button>
            </div>
            <div class="cal">
              <div class="cal-weekdays">
                <span v-for="label in weekdayLabels" :key="label">{{ label }}</span>
              </div>
              <div class="cal-weeks" :class="{ 'cal-weeks--week': isWeek }">
                <!-- Week mode: the whole row is the button. Day mode: each day is. -->
                <component
                  :is="isWeek ? 'button' : 'div'"
                  v-for="week in weeks"
                  :key="week[0].ts"
                  :type="isWeek ? 'button' : undefined"
                  class="cal-week"
                  :class="{ selected: isWeek && week[0].ts === draftWeekStart }"
                  :aria-label="isWeek ? weekLabel(week) : undefined"
                  :aria-pressed="isWeek ? week[0].ts === draftWeekStart : undefined"
                  @click="isWeek && pickWeek(week)"
                >
                  <component
                    :is="isWeek ? 'span' : 'button'"
                    v-for="day in week"
                    :key="day.ts"
                    :type="isWeek ? undefined : 'button'"
                    class="cal-day"
                    :class="{ other: day.otherMonth, today: day.ts === today, selected: !isWeek && day.ts === draftDay }"
                    :aria-pressed="isWeek ? undefined : day.ts === draftDay"
                    @click="!isWeek && pickDay(day)"
                  >
                    <span class="cal-num">{{ day.day }}</span>
                  </component>
                </component>
              </div>
            </div>
          </template>

          <template v-else-if="draftGranularity === 'month'">
            <div class="stage-head">
              <button type="button" class="stage-nav" :aria-label="t('transactions.dateModal.prevYear')" @click="monthPageYear--">
                <MdiIcon name="mdiChevronLeft" :size="22" />
              </button>
              <span class="stage-title">{{ monthPageYear }}</span>
              <button type="button" class="stage-nav" :aria-label="t('transactions.dateModal.nextYear')" @click="monthPageYear++">
                <MdiIcon name="mdiChevronRight" :size="22" />
              </button>
            </div>
            <div class="pick-grid">
              <button
                v-for="(label, idx) in MONTHS_SHORT"
                :key="label"
                type="button"
                class="pick-cell"
                :class="{
                  selected: idx === draft.month && monthPageYear === draft.year,
                  current: idx === todayMonth && monthPageYear === todayYear,
                }"
                :aria-pressed="idx === draft.month && monthPageYear === draft.year"
                @click="pickMonth(idx)"
              >
                {{ label }}
              </button>
            </div>
          </template>

          <template v-else-if="draftGranularity === 'year'">
            <div class="stage-head">
              <button type="button" class="stage-nav" :aria-label="t('layout.periodPicker.prevYears')" @click="yearPageStart -= YEARS_PER_PAGE">
                <MdiIcon name="mdiChevronLeft" :size="22" />
              </button>
              <span class="stage-title">{{ yearPage[0] }} – {{ yearPage[yearPage.length - 1] }}</span>
              <button type="button" class="stage-nav" :aria-label="t('layout.periodPicker.nextYears')" @click="yearPageStart += YEARS_PER_PAGE">
                <MdiIcon name="mdiChevronRight" :size="22" />
              </button>
            </div>
            <div class="pick-grid">
              <button
                v-for="y in yearPage"
                :key="y"
                type="button"
                class="pick-cell"
                :class="{ selected: y === draft.year, current: y === todayYear }"
                :aria-pressed="y === draft.year"
                @click="pickYear(y)"
              >
                {{ y }}
              </button>
            </div>
          </template>

          <div v-else class="stage-all">
            <span class="stage-all-icon"><MdiIcon name="mdiAllInclusive" :size="32" /></span>
            <span class="stage-all-title">{{ t('period.allTime') }}</span>
            <p class="empty">{{ t('layout.periodPicker.allHint') }}</p>
          </div>
        </div>
      </Segmented>

      <div class="picker-footer">
        <p class="summary">
          <span class="summary-label">{{ t('layout.periodPicker.selected') }}</span>
          <span class="summary-value">{{ summary }}</span>
        </p>

        <div class="btn-row">
          <button
            v-if="todayButtonTitle"
            type="button"
            class="btn btn-secondary"
            :title="todayButtonTitle"
            :disabled="draftIsToday"
            @click="goToToday"
          >
            {{ t('common.today') }}
          </button>
          <button type="button" class="btn btn-primary" @click="confirm">{{ t('common.confirm') }}</button>
        </div>
      </div>
    </div>
  </Modal>
</template>

<style lang="scss" scoped>
/* Tabs, the panel, then the footer — 16px apart. */
.picker {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* Every panel is this tall — the calendar's: its head (32 + 8), the weekday
   row (24 + 4) and six weeks of 40px rows 2px apart (6 × 40 + 5 × 2). The
   month and year grids stretch to the same height. */
.stage {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: calc(32px + 8px + 24px + 4px + 6 * 40px + 5 * 2px);
}

.stage-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 32px;
  flex-shrink: 0;
}

.stage-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: var(--surface-2);
  color: var(--text-secondary);
  border-radius: 50%;
  cursor: pointer;
  @include transition(transform);

  &:active {
    transform: scale(var(--press-scale));
  }
}

.stage-title {
  font-size: var(--fs-callout);
  font-weight: 600;
  color: var(--text-primary);
}

/* MONTHS is lowercase nominative in uk ("грудень"). */
.stage-title--month {
  text-transform: capitalize;
}

/* ---------- Calendar ---------- */
.cal {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  align-items: center;
  height: 24px;
  font-size: var(--fs-caption);
  font-weight: 600;
  color: var(--text-muted);
  text-align: center;
}

.cal-weeks {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cal-week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  height: 40px;
  width: 100%;
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  border-radius: var(--radius-pill);
}

.cal-weeks--week .cal-week {
  cursor: pointer;
  @include transition(background-color);

  @include hover() {
    background: var(--surface-2);
  }
}

.cal-week.selected,
.cal-weeks--week .cal-week.selected:hover {
  background: var(--accent);
}

.cal-day {
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  font-size: var(--fs-body);
  color: var(--text-primary);
}

button.cal-day {
  cursor: pointer;
}

.cal-num {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  @include transition((background-color, color));
}

button.cal-day {
  @include hover() {
    .cal-num {
      background: var(--surface-2);
    }
  }
}

.cal-day.other {
  color: var(--text-muted);
}

.cal-day.today .cal-num {
  box-shadow: inset 0 0 0 1px var(--accent);
  color: var(--accent);
}

.cal-day.selected .cal-num,
button.cal-day.selected:hover .cal-num {
  background: var(--accent);
  color: var(--on-accent);
}

/* Inside the selected week's accent band. */
.cal-week.selected .cal-day {
  color: var(--on-accent);
}
.cal-week.selected .cal-day.other {
  opacity: 0.7;
}
.cal-week.selected .cal-day.today .cal-num {
  box-shadow: inset 0 0 0 1px var(--on-accent);
  color: var(--on-accent);
}

/* ---------- Month and year grids ---------- */
.pick-grid {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(4, 1fr);
  gap: 8px;
}

.pick-cell {
  position: relative;
  border: none;
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--fs-body);
  font-weight: 600;
  color: var(--text-primary);
  cursor: pointer;
  @include transition((transform, background-color, color));

  &:active {
    transform: scale(var(--press-scale));
  }
}

.pick-cell.selected {
  background: var(--accent);
  color: var(--on-accent);
}

/* A dot on today's month/year, apart from the selection, so paging through
   other years doesn't lose track of where today is. */
.pick-cell.current::after {
  content: '';
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}

.pick-cell.selected.current::after {
  background: var(--on-accent);
}

/* ---------- All time ---------- */
.stage-all {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.stage-all-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text-secondary);
}

.stage-all-title {
  font-size: var(--fs-headline);
  font-weight: 700;
}

.stage-all .empty {
  max-width: 280px;
  padding-top: 0;
}

/* ---------- Footer ---------- */
.picker-footer {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.summary {
  display: flex;
  justify-content: center;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  font-size: var(--fs-footnote);
}

/* One line whatever the label, so the sheet's height stays put. */
.summary-label {
  flex-shrink: 0;
  color: var(--text-muted);
}

.summary-value {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-weight: 700;
  color: var(--text-primary);
}
</style>

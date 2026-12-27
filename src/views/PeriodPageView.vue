<script setup lang="ts">
  import { computed, nextTick, onUnmounted, ref } from 'vue'
  import PeriodSwitcher from '../components/layout/PeriodSwitcher.vue'
  import { usePeriodStore } from '../stores/period'
  import {
    registerPeriodNavigator,
    type PeriodTransitionDirection,
  } from '../composables/usePeriodTransition'
  import { DUR_BASE_MS, DUR_FAST_MS, DUR_SLOW_MS, prefersReducedMotion } from '../utils/motion'
  import { pushSample, releaseVelocity, rubberBand, swipeCommit, type Sample } from '../utils/gesture'
  import { haptic } from '../utils/haptics'

  const period = usePeriodStore()

  // Swipe left/right over the page content switches the period (like paging
  // through a gallery: swipe left brings in the next period, swipe right
  // brings back the previous one). The content follows the finger once the
  // gesture is clearly horizontal (past a small distance and dominantly
  // sideways), so it never hijacks normal vertical scrolling. On release it
  // pages when it travelled far enough or was a quick flick (see
  // utils/gesture.ts's swipeCommit), and springs back otherwise.
  const SWIPE_THRESHOLD = 60
  // How far (px) the content gives under the finger when there's nowhere to page to ('all').
  const DEAD_END_GIVE = 40
  let touchStartX = 0
  let touchStartY = 0
  let samples: Sample[] = []
  let contentWidth = 0
  // Locked true for the rest of the current gesture as soon as it reads as a
  // horizontal swipe (see onTouchMove) — lets onTouchMove tell a real swipe
  // apart from an ordinary vertical scroll without redoing the "how
  // horizontal is this" math on every move.
  let isSwiping = false

  // The finger's horizontal offset while it drags the content.
  const dragX = ref(0)
  const dragging = ref(false)
  // True while the content springs back after a swipe that didn't page.
  const settling = ref(false)
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  function onTouchStart(e: TouchEvent) {
    touchStartX = e.touches[0].clientX
    touchStartY = e.touches[0].clientY
    samples = [{ pos: touchStartX, time: e.timeStamp }]
    contentWidth = contentEl.value?.offsetWidth || window.innerWidth
    isSwiping = false
  }

  // Left unhandled, a mostly-but-not-perfectly horizontal drag still lets the
  // browser natively scroll the list underneath by its small vertical
  // component (only the CSS `touch-action: pan-y` on .view-scroll is there to
  // stop horizontal panning, so vertical panning is still native). On iOS
  // that leaves the list mid-momentum right as the finger lifts, and the very
  // next tap *anywhere* — including a BottomNav/SideNav tab, nowhere near the
  // list — gets swallowed settling that deceleration instead of registering,
  // so switching tabs right after a period-swipe needed a second tap. Once a
  // move reads as a swipe (dominantly horizontal), preventDefault() on every
  // further touchmove of this gesture keeps the browser from ever starting
  // that native pan in the first place.
  function onTouchMove(e: TouchEvent) {
    if (navigating.value) return // the content belongs to the slide until it lands
    const touch = e.touches[0]
    const dx = touch.clientX - touchStartX
    const dy = touch.clientY - touchStartY
    if (!isSwiping) {
      if (Math.abs(dx) < 10) return // too little movement yet to tell swipe from scroll
      if (Math.abs(dx) < Math.abs(dy) * 1.5) return // reads as a vertical scroll — let the browser handle it natively
      if (contentEl.value?.querySelector('[data-reorder="on"]')) return // a list is being put in order (useReorder.ts): sideways moves its tiles
      isSwiping = true
      dragging.value = true
      settling.value = false
    }
    e.preventDefault()
    pushSample(samples, { pos: touch.clientX, time: e.timeStamp })
    // No prev/next in 'all' (mirrors the hidden chevrons): the content only gives a little.
    dragX.value = period.granularity === 'all' ? rubberBand(dx, DEAD_END_GIVE) : dx
  }

  function onTouchEnd(e: TouchEvent) {
    if (!isSwiping) return
    isSwiping = false
    dragging.value = false
    const touch = e.changedTouches[0]
    const dx = touch.clientX - touchStartX
    pushSample(samples, { pos: touch.clientX, time: e.timeStamp })
    const commit = period.granularity === 'all' ? 0 : swipeCommit(dx, releaseVelocity(samples), { distance: SWIPE_THRESHOLD })
    if (!commit) return settle()
    haptic('tick')
    // Adds the exit class before the offset goes back to 0 in this same tick,
    // so the exit slide carries on from where the finger let go.
    navigate(commit < 0 ? 'next' : 'prev')
    dragX.value = 0
  }

  function onTouchCancel() {
    if (!isSwiping) return
    isSwiping = false
    dragging.value = false
    settle()
  }

  /** Springs the content back to rest after a swipe that didn't page. */
  function settle() {
    if (settleTimer) clearTimeout(settleTimer)
    settling.value = true
    dragX.value = 0
    settleTimer = setTimeout(() => {
      settling.value = false
      settleTimer = null
    }, DUR_SLOW_MS)
  }

  // Passed as custom properties and data attributes, never through :class:
  // runSlide() below drives the slide classes with classList, and a :class
  // binding that changes rewrites className and wipes them out.
  const contentStyle = computed(() =>
    dragX.value
      ? {
          '--swipe-x': `${dragX.value}px`,
          '--swipe-fade': String(1 - Math.min(0.5, Math.abs(dragX.value) / (contentWidth || 1))),
        }
      : undefined,
  )

  // ---------- Slide transition ----------
  // Same animation for a swipe, the chevron clicks (PeriodSwitcher.vue emits
  // instead of calling the store directly, see there), AND double-tapping the
  // active bottom/side-nav tab to jump back to today (see
  // usePeriodTransition.ts — that one calls in from outside this component
  // entirely). `runSlide()` owns the choreography: slide the current period
  // out, run the caller's `mutate` (whatever store change it actually wants),
  // then slide the new period in from the opposite edge. Done with plain
  // classList/timers rather than <Transition> because there's nothing to
  // mount/unmount here — RouterView's component instance stays alive across a
  // period change (it just re-renders reactively), so a key-based
  // <Transition> would force an unwanted remount (losing scroll/select-mode
  // state, flashing the Teleport-ed FAB in OperationsDataView.vue) just to get
  // an enter/leave hook.
  const SLIDE_OUT_MS = DUR_FAST_MS
  const SLIDE_IN_MS = DUR_BASE_MS

  const contentEl = ref<HTMLElement | null>(null)
  const navigating = ref(false)

  function wait(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms))
  }

  async function runSlide(direction: PeriodTransitionDirection, mutate: () => void) {
    if (navigating.value) return
    const el = contentEl.value
    // Less motion asked for: the period just changes.
    if (!el || prefersReducedMotion()) {
      mutate()
      return
    }
    navigating.value = true

    el.classList.add(direction === 'next' ? 'slide-exit-next' : 'slide-exit-prev')
    await wait(SLIDE_OUT_MS)

    mutate()
    await nextTick() // let the new period's content actually paint before it slides in

    // Snap the (now new) content to the opposite edge with transitions
    // disabled, force layout so the browser commits that as a real frame,
    // then drop back to the base class — the resulting change (edge → resting
    // position) is what animates in.
    el.classList.remove('slide-exit-next', 'slide-exit-prev')
    el.classList.add('slide-snap', direction === 'next' ? 'slide-enter-next' : 'slide-enter-prev')
    void el.offsetWidth
    el.classList.remove('slide-snap', 'slide-enter-next', 'slide-enter-prev')

    await wait(SLIDE_IN_MS)
    navigating.value = false
  }

  function navigate(direction: PeriodTransitionDirection) {
    if (period.granularity === 'all') return
    runSlide(direction, () => (direction === 'next' ? period.next() : period.prev()))
  }

  const unregisterPeriodNavigator = registerPeriodNavigator(runSlide)
  onUnmounted(() => {
    unregisterPeriodNavigator()
    if (settleTimer) clearTimeout(settleTimer)
  })
</script>

<template>
  <div class="view">
    <PeriodSwitcher @prev="navigate('prev')" @next="navigate('next')" />
    <div
      class="view-scroll"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
    >
      <div
        ref="contentEl"
        class="view-scroll-content"
        :style="contentStyle"
        :data-navigating="navigating || undefined"
        :data-dragging="dragging || undefined"
        :data-settling="settling || undefined"
      >
        <RouterView />
      </div>
    </div>
  </div>
</template>

<style scoped>
.view-scroll {
  /* Let the browser handle vertical panning as usual but stop it from
     interpreting a horizontal drag here as an edge-swipe back/forward
     navigation gesture — our own touch handlers own that axis instead. */
  touch-action: pan-y;
}

.view-scroll-content {
  transition: transform var(--dur-base) var(--ease-standard), opacity var(--dur-base) var(--ease-standard);
}

/* --swipe-x / --swipe-fade: the finger's offset (see contentStyle). Only
   while a swipe is under way: at rest the content carries no transform, so it
   isn't a containing block or a layer of its own. */
.view-scroll-content[data-dragging],
.view-scroll-content[data-settling] {
  transform: translateX(var(--swipe-x, 0px));
  opacity: var(--swipe-fade, 1);
}

/* Follows the finger 1:1. */
.view-scroll-content[data-dragging] {
  transition: none;
}

/* Springs back after a swipe that didn't page. */
.view-scroll-content[data-settling] {
  transition: transform var(--dur-slow) var(--ease-spring), opacity var(--dur-base) var(--ease-standard);
}

.view-scroll-content[data-navigating] {
  /* Blocks taps on rows/buttons mid-slide instead of letting a stray tap
     land on content that's still animating into place. */
  pointer-events: none;
}

.view-scroll-content.slide-exit-next,
.view-scroll-content.slide-exit-prev {
  transition-duration: var(--dur-fast);
  transition-timing-function: var(--ease-exit);
}
.view-scroll-content.slide-exit-next {
  transform: translateX(-100%);
  opacity: 0;
}
.view-scroll-content.slide-exit-prev {
  transform: translateX(100%);
  opacity: 0;
}

.view-scroll-content.slide-snap {
  transition: none;
}
.view-scroll-content.slide-enter-next {
  transform: translateX(100%);
  opacity: 0;
}
.view-scroll-content.slide-enter-prev {
  transform: translateX(-100%);
  opacity: 0;
}
</style>

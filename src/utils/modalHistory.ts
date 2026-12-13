/**
 * Browser history entries for open popups (components/common/Modal.vue, wired
 * up in composables/useModalTopmost.ts). Each open popup gets an entry of its
 * own on top of the page's, at the same address, so the browser's Back —
 * Android's hardware Back above all — closes the topmost popup instead of
 * switching the page under it, and on the first screen of an installed PWA
 * instead of leaving the app. A popup closed any other way (✕, Esc, a swipe,
 * saving) takes its entry back with it, so Back never lands on one that's
 * already gone.
 *
 * Our entries copy the router's state, whose `position` (vue-router's index
 * of the entry) they share with the page's own, and add MODAL_DEPTH_KEY: how
 * many popups deep the entry is. A move between entries of one position —
 * Back closing a popup, or our own history.go() after one closed — is kept
 * from the router, whose popstate listener never hears it: for the router
 * nothing happened, the address is the same. A move to another position is a
 * page change, and the router's to handle.
 *
 * A navigation waits for history to catch up (`settled`, see router/index.ts):
 * a popup closed and a page pushed right after (SettingsModal's links) would
 * otherwise put the page on top of the popup's entry, and the go() taking
 * that entry back would then take the page away with it.
 */

/** The history.state key for how many popups deep an entry is: 0 (or absent) for a page's own. */
export const MODAL_DEPTH_KEY = 'toomoneyModalDepth'

// How long a history.go() of ours may take to answer before it's given up on.
const GO_TIMEOUT_MS = 1000

export interface HistoryLike {
  readonly state: unknown
  pushState(data: unknown, unused: string): void
  replaceState(data: unknown, unused: string): void
  go(delta: number): void
}

export interface PopStateLike {
  readonly state: unknown
  stopImmediatePropagation(): void
}

export interface ModalHistoryOptions {
  history: HistoryLike
  /** `window`. Listened to in the capture phase, so popstate is heard before the router's own listener, which it can then keep it from. */
  target: { addEventListener(type: 'popstate', listener: (event: PopStateLike) => void, capture: boolean): void }
  /** How many popups are open. */
  openCount: () => number
  /** Asks every popup open above the `depth` lowest ones to close, as their ✕ would. Whether each does is up to its owner (a busy confirm dialog stays). */
  closeAbove: (depth: number) => void
  /** Runs `fn` once what just changed has reached the popups (Vue's nextTick), so one that Back closed counts as closed. */
  defer: (fn: () => void) => void
}

function recordOf(state: unknown): Record<string, unknown> {
  return state !== null && typeof state === 'object' ? (state as Record<string, unknown>) : {}
}

/** How many popups deep a history entry is: 0 for a page's own. */
export function modalDepthOf(state: unknown): number {
  const depth = recordOf(state)[MODAL_DEPTH_KEY]
  return typeof depth === 'number' && depth > 0 ? depth : 0
}

function positionOf(state: unknown): unknown {
  return recordOf(state).position
}

export function createModalHistory(options: ModalHistoryOptions) {
  const { history } = options
  // Popup entries above the page's own, at the entry history is on.
  let depth = modalDepthOf(history.state)
  // That page's position (see the file's doc comment); unknown until the router has set one.
  let page = positionOf(history.state)
  // The depth a history.go() of ours is on its way to, until its popstate comes.
  let heading: number | null = null
  let headingTimer: ReturnType<typeof setTimeout> | undefined
  let scheduled = false
  let waiting: (() => void)[] = []

  function release() {
    if (scheduled || heading !== null) return
    const resolved = waiting
    waiting = []
    for (const resolve of resolved) resolve()
  }

  function schedule() {
    if (scheduled) return
    scheduled = true
    options.defer(sync)
  }

  /** One entry per open popup: pushes the ones missing, goes back past the ones whose popup has closed. */
  function sync() {
    scheduled = false
    if (heading !== null) return // its popstate syncs again
    const open = options.openCount()
    if (open > depth) {
      if (depth === 0) {
        page = positionOf(history.state)
        // The page's own entry carries the key too, at 0: the router copies the
        // last state it saw into the entry it leaves (vue-router's push), and
        // that may have been a popup's.
        const state = recordOf(history.state)
        if (!(MODAL_DEPTH_KEY in state)) history.replaceState({ ...state, [MODAL_DEPTH_KEY]: 0 }, '')
      }
      while (depth < open) {
        depth++
        history.pushState({ ...recordOf(history.state), [MODAL_DEPTH_KEY]: depth }, '')
      }
    } else if (open < depth) {
      heading = open
      headingTimer = setTimeout(() => {
        // No popstate came (the entries went some other way): carry on from wherever history is.
        heading = null
        depth = modalDepthOf(history.state)
        page = positionOf(history.state)
        schedule()
      }, GO_TIMEOUT_MS)
      history.go(open - depth)
      return
    }
    release()
  }

  function onPopState(event: PopStateLike) {
    const arrived = modalDepthOf(event.state)
    const ours = heading !== null && arrived === heading
    heading = null
    clearTimeout(headingTimer)
    const position = positionOf(event.state)
    if (page === undefined || position !== page) {
      // Another page: the router's. If it's a popup's entry (left under a page
      // pushed while that popup was open), sync steps down to the page's own.
      page = position
      depth = arrived
      schedule()
      return
    }
    event.stopImmediatePropagation()
    depth = arrived
    // Back (or Forward) by the user rather than a go() of ours: the popups
    // above where it landed close. One that won't gets its entry back (sync).
    if (!ours && options.openCount() > arrived) options.closeAbove(arrived)
    schedule()
  }

  options.target.addEventListener('popstate', onPopState, true)
  // Reloaded on a popup's entry: nothing is open any more, back to the page's own.
  schedule()

  return {
    /** The open popups changed. */
    update: schedule,
    /**
     * The router has moved to another entry (a page pushed or replaced). Popup
     * entries under a pushed page stay behind; popups still open get entries
     * of their own on the new one.
     */
    pageChanged() {
      if (heading !== null) return // its popstate reads where history is
      page = positionOf(history.state)
      depth = modalDepthOf(history.state)
      schedule()
    },
    /** Resolves once history has one entry per open popup — what a navigation waits for. */
    settled(): Promise<void> {
      if (!scheduled && heading === null) return Promise.resolve()
      return new Promise((resolve) => waiting.push(resolve))
    },
  }
}

export type ModalHistory = ReturnType<typeof createModalHistory>

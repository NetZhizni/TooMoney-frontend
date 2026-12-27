import { computed, nextTick, onBeforeUnmount, shallowReactive, watch, type ComputedRef, type Ref } from 'vue'
import { createModalHistory } from '../utils/modalHistory'

// Module-level (one shared stack for the whole app, not per-component): the
// ids of every Modal currently open, in the order they were opened. Every
// Modal is Teleported to <body>, so DOM order can't tell us which one was
// opened last — this can. Reactive on purpose: as a plain array the
// `computed` returned below tracked nothing, so it cached whatever it saw on
// its first read and never changed — a Modal with another one opened over it
// stayed non-inert (and kept its Tab trap listening) for good.
const openIds = shallowReactive<symbol[]>([])
// The ones that aren't a popup but a mode of what's under them (`mode: true`).
const modes = new Set<symbol>()
// How to ask each open Modal to close (its `requestClose`), for the browser's Back.
const closers = new Map<symbol, () => void>()

// A history entry for each open Modal, so the browser's Back — Android's
// hardware Back above all — closes the topmost one instead of switching the
// page under it (see utils/modalHistory.ts). Created when this module is
// first imported (router/index.ts does, before the app mounts), so a reload
// on a popup's entry is put right before the first navigation.
const modalHistory = createModalHistory({
  history: window.history,
  target: window,
  openCount: () => openIds.length,
  closeAbove: (depth) => {
    for (const id of openIds.slice(depth).reverse()) closers.get(id)?.()
  },
  defer: (fn) => void nextTick(fn),
})

/** Resolves once history has an entry for each open Modal and no other: what a navigation waits for (router/index.ts). */
export function modalHistorySettled(): Promise<void> {
  return modalHistory.settled()
}

/** Tells the popups' history entries that the router has moved to another entry (router/index.ts). */
export function modalHistoryPageChanged() {
  modalHistory.pageChanged()
}

function setAppInert(inert: boolean) {
  // The Vue app root — everything a Modal isn't. Marking it `inert` while
  // any popup is open removes it (and every button in it) from Tab order
  // entirely, so focus can no longer wander behind an open popup and
  // trigger another one from there.
  const app = document.getElementById('app')
  if (app) app.inert = inert
}

function openIdsChanged() {
  setAppInert(openIds.some((id) => !modes.has(id)))
  modalHistory.update()
}

/**
 * Registers a Modal's `open` state with the shared stack and reports
 * whether it's the topmost (most recently opened) one. Modal.vue uses this
 * to keep `tabindex`/Tab navigation confined to whichever popup is actually
 * on top: the app root goes `inert` as soon as anything is open, and if a
 * second Modal opens over a first (e.g. a confirm dialog over a page-local
 * modal), the first is marked `inert` too until the one above it closes.
 * `close` is how the browser's Back asks it to close.
 *
 * `mode: true` is for a mode of the page, or of a popup, (useReorder.ts)
 * rather than a popup over it: Back leaves the mode, and what's under it stays
 * usable. For itself a mode is topmost with nothing opened over it; a popup is
 * whatever modes it's in.
 */
export function useModalTopmost(open: Ref<boolean> | ComputedRef<boolean>, close?: () => void, { mode = false } = {}) {
  const id = Symbol('modal')
  if (close) closers.set(id, close)
  if (mode) modes.add(id)

  watch(
    open,
    (isOpen) => {
      const idx = openIds.indexOf(id)
      if (isOpen && idx === -1) openIds.push(id)
      else if (!isOpen && idx !== -1) openIds.splice(idx, 1)
      else return
      openIdsChanged()
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    closers.delete(id)
    const idx = openIds.indexOf(id)
    if (idx !== -1) {
      openIds.splice(idx, 1)
      openIdsChanged()
    }
    modes.delete(id)
  })

  return computed(() => openIds.findLast((other) => mode || !modes.has(other)) === id)
}

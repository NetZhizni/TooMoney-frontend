import { ref } from 'vue'
import { rubberBand as rubberBandTo } from '../utils/gesture'

export type SwipeDirection = 'up' | 'down'

/** Movement (px) before a press counts as a drag rather than a tap. */
const SLOP = 6
/** Vertical travel (px) that commits a swipe on release… */
const SWIPE_DISTANCE = 24
/** …or a shorter flick, if it covers at least this much (px) at this speed (px/ms). */
const FLICK_DISTANCE = 12
const FLICK_SPEED = 0.3
/** Furthest (px) the content follows the finger. */
const FOLLOW_LIMIT = 14
/** How long (ms) after a drag a `click` still belongs to that drag. */
const CLICK_GRACE = 400

/** utils/gesture.ts's rubberBand, held to this control's FOLLOW_LIMIT by default. */
export function rubberBand(delta: number, limit = FOLLOW_LIMIT): number {
  return rubberBandTo(delta, limit)
}

/** Which way a vertical drag of `dy` px over `ms` milliseconds swiped, or null if it was too short and too slow. */
export function swipeDirection(dy: number, ms: number): SwipeDirection | null {
  const distance = Math.abs(dy)
  const flick = distance >= FLICK_DISTANCE && distance / Math.max(ms, 1) >= FLICK_SPEED
  if (distance < SWIPE_DISTANCE && !flick) return null
  return dy < 0 ? 'up' : 'down'
}

/**
 * Up/down swipe on a small control that also has a tap action, like the
 * avatar in Google's apps, where a swipe switches accounts and a tap opens
 * the account list. Bind the handlers to the element's pointer events and
 * give it `touch-action: none`, or the browser scrolls (or pulls to refresh)
 * instead.
 *
 * `offset` (px) lets the element's content follow the finger while
 * `dragging`; it drops back to 0 on release. The tap handler must check
 * `consumeClick()` first: a press that became a drag must not also do the
 * tap action (a mouse drag still fires `click`).
 */
export function useVerticalSwipe(onSwipe: (direction: SwipeDirection) => void) {
  const offset = ref(0)
  const dragging = ref(false)

  let pointerId: number | null = null
  let startX = 0
  let startY = 0
  let startTime = 0
  // A time window, not a flag: a touch drag fires no click at all, and a
  // leftover flag would swallow the next keyboard Enter on the control.
  let suppressClickUntil = 0

  function finish(wasDrag: boolean) {
    pointerId = null
    dragging.value = false
    offset.value = 0
    if (wasDrag) suppressClickUntil = performance.now() + CLICK_GRACE
  }

  function onPointerDown(e: PointerEvent) {
    if (pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return
    pointerId = e.pointerId
    startX = e.clientX
    startY = e.clientY
    startTime = e.timeStamp
    suppressClickUntil = 0
  }

  function onPointerMove(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (!dragging.value) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return
      // Sideways isn't ours to handle, but it isn't a tap either.
      if (Math.abs(dx) > Math.abs(dy)) return finish(true)
      dragging.value = true
      // Keep getting moves (and the up) once the pointer leaves the element: mouse and pen aren't captured implicitly.
      ;(e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId)
    }
    offset.value = rubberBand(dy)
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    const wasDrag = dragging.value
    const direction = wasDrag ? swipeDirection(e.clientY - startY, e.timeStamp - startTime) : null
    finish(wasDrag)
    if (direction) onSwipe(direction)
  }

  function onPointerCancel(e: PointerEvent) {
    if (e.pointerId === pointerId) finish(dragging.value)
  }

  /** True when this click is the tail of a drag and should be ignored. */
  function consumeClick(): boolean {
    const suppressed = performance.now() < suppressClickUntil
    suppressClickUntil = 0
    return suppressed
  }

  return { offset, dragging, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, consumeClick }
}

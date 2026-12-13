import { onBeforeUnmount } from 'vue'
import { haptic } from '../utils/haptics'

/** How long (ms) a finger has to stay down. */
const DELAY_MS = 450
/** How far (px) it may wander meanwhile: past this it's a scroll or a drag, not a press. */
const MOVE_TOLERANCE = 8
/** How long (ms) after the finger lifts a `click` still belongs to the long press. */
const CLICK_GRACE_MS = 400
/** Upper bound on swallowing clicks after a long press whose release never arrived (the row went away). */
const MAX_HOLD_MS = 10_000

/**
 * Long press on touch, right-click on desktop. One instance serves a whole
 * list: the handlers take the row's payload. Bind on the row:
 *
 *   @pointerdown="lp.onPointerdown($event, row)"  @pointermove="lp.onPointermove"
 *   @pointerup="lp.onPointerup"  @pointercancel="lp.onPointerup"
 *   @contextmenu="lp.onContextmenu($event, row)"
 *   @click="lp.consumeClick() || open(row)"
 *
 * and give the row `-webkit-touch-callout: none; user-select: none`, or iOS
 * shows its own selection menu over ours.
 */
export function useLongPress<T>(onLongPress: (payload: T) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let startX = 0
  let startY = 0
  let firedThisPress = false
  // Clicks until then end a long press, not a tap. A time, not a flag: a
  // leftover flag would swallow the next keyboard Enter on a row.
  let suppressClickUntil = 0

  function cancel() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function fire(payload: T) {
    cancel()
    haptic('tick')
    onLongPress(payload)
  }

  onBeforeUnmount(cancel)

  return {
    onPointerdown(e: PointerEvent, payload: T) {
      // A mouse has its right button for this (onContextmenu).
      if (e.pointerType === 'mouse') return
      startX = e.clientX
      startY = e.clientY
      firedThisPress = false
      suppressClickUntil = 0
      cancel()
      timer = setTimeout(() => {
        firedThisPress = true
        // Until the finger lifts (onPointerup), whatever click it ends with is ours.
        suppressClickUntil = performance.now() + MAX_HOLD_MS
        fire(payload)
      }, DELAY_MS)
    },
    onPointermove(e: PointerEvent) {
      if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > MOVE_TOLERANCE) cancel()
    },
    /** Bind to both pointerup and pointercancel. */
    onPointerup() {
      cancel()
      if (firedThisPress) {
        firedThisPress = false
        suppressClickUntil = performance.now() + CLICK_GRACE_MS
      }
    },
    cancel,
    onContextmenu(e: MouseEvent, payload: T) {
      e.preventDefault()
      // Android also fires contextmenu during a long press: already handled.
      if (performance.now() < suppressClickUntil) return
      fire(payload)
    },
    /** Call first in the row's click handler: true for the click that ends a long press. */
    consumeClick(): boolean {
      return performance.now() < suppressClickUntil
    },
  }
}

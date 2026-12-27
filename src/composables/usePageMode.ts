import { onBeforeUnmount, watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useModalTopmost } from './useModalTopmost'

/**
 * A mode of a page, or of a popup, that isn't a popup itself: putting a list
 * in order (useReorder.ts), picking operations to merge. Back and Esc end it
 * before anything under it closes, and so does leaving the page; the page or
 * popup it's in stays usable meanwhile.
 *
 * `onEscape` is for a mode that has something of its own to cancel first.
 */
export function usePageMode(active: Ref<boolean>, exit: () => void, onEscape: () => void = exit) {
  const isTopmost = useModalTopmost(active, exit, { mode: true })

  // Heard in the capture phase, before the popup the mode may be in: that one would close.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || !isTopmost.value) return
    e.preventDefault()
    onEscape()
  }
  watch(active, (on) => {
    if (on) document.addEventListener('keydown', onKeydown, true)
    else document.removeEventListener('keydown', onKeydown, true)
  })
  onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown, true))

  // Runs before the router waits for the mode's history entry to go (the first guard in router/index.ts).
  onBeforeRouteLeave(exit)
}

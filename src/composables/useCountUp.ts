import { onUnmounted, ref, watch, type Ref } from 'vue'
import { DUR_EMPHASIS_MS, prefersReducedMotion } from '../utils/motion'

/**
 * Smoothly animates a displayed number toward whatever `source` changes to,
 * instead of the figure just snapping — used for balance/total figures so a
 * period switch, currency switch, or a live data update reads as a
 * value "counting" to its new total rather than jumping. With reduced motion
 * asked for, the figure just changes.
 *
 * `subject` names what the figure is about (the account a details sheet
 * shows, say): when it changes, the figure jumps to the new one's value
 * instead of counting from the previous one's.
 */
export function useCountUp<T extends number | null>(
  source: Ref<T>,
  opts: { duration?: number; subject?: () => unknown } = {},
): Ref<T> {
  const duration = opts.duration ?? DUR_EMPHASIS_MS
  const display = ref(source.value) as Ref<T>
  let raf: number | null = null

  function stop() {
    if (raf != null) cancelAnimationFrame(raf)
    raf = null
  }

  function animate(from: number, to: number) {
    stop()
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      display.value = (from + (to - from) * eased) as T
      raf = t < 1 ? requestAnimationFrame(step) : null
    }
    raf = requestAnimationFrame(step)
  }

  watch([source, () => opts.subject?.()], ([to, subject], [from, prevSubject]) => {
    // Null means "loading" (not a real number) — jump straight through it
    // rather than animating from/to a placeholder.
    if (to == null || from == null || subject !== prevSubject || prefersReducedMotion()) {
      stop()
      display.value = to
      return
    }
    animate(from, to)
  })

  onUnmounted(stop)

  return display
}

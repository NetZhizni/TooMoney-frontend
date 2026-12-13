import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

export interface ToastOptions {
  text: string
  actionLabel?: string
  onAction?: () => void
  timeoutMs?: number
}

export type Toast = ToastOptions & { id: number; timeoutMs: number }

const DEFAULT_TIMEOUT_MS = 4000

/**
 * The one short-lived notice at the bottom of the screen, with an optional
 * action ("Undo", "Go to"): ActionToast.vue, mounted once in App.vue, shows
 * `current`. A new toast replaces the one on screen.
 */
export const useToastsStore = defineStore('toasts', () => {
  const current = shallowRef<Toast | null>(null)
  let timer: ReturnType<typeof setTimeout> | null = null
  let seq = 0

  function show(opts: ToastOptions) {
    if (timer) clearTimeout(timer)
    const id = ++seq
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
    current.value = { ...opts, timeoutMs, id }
    timer = setTimeout(() => dismiss(id), timeoutMs)
  }

  /** Hides the toast; with `id`, only if that one is still the one on screen. */
  function dismiss(id?: number) {
    if (id != null && current.value?.id !== id) return
    if (timer) clearTimeout(timer)
    timer = null
    current.value = null
  }

  /** The toast's action button: hides it, then runs the action. */
  function act() {
    const toast = current.value
    dismiss()
    toast?.onAction?.()
  }

  return { current, show, dismiss, act }
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toasts = vi.hoisted(() => ({ show: vi.fn() }))
vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn() }))
vi.mock('../useModalTopmost', () => ({ useModalTopmost: () => ({ value: true }) }))
vi.mock('../../stores/toasts', () => ({ useToastsStore: () => toasts }))
vi.mock('../../i18n', () => ({ t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join(' ')}` : key) }))

import { effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue'
import { useReorder } from '../useReorder'

const itemsOf = (...ids: string[]) => ids.map((id) => ({ id }))

// The drag itself needs a real browser; this is what the list shows around a move.
describe('useReorder', () => {
  let scope: EffectScope

  beforeEach(() => {
    vi.stubGlobal('document', { activeElement: null, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    vi.stubGlobal('HTMLElement', class {})
    // onBeforeUnmount outside a component only warns.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    toasts.show.mockClear()
    scope = effectScope()
  })
  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function setup(ids: string[]) {
    const items = shallowRef(itemsOf(...ids))
    const enabled = ref(true)
    // Resolved (or rejected) by hand, like a save still under way.
    const pending: { resolve: () => void; reject: (error: Error) => void }[] = []
    const save = vi.fn((_ids: string[], _movedId: string) => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })))
    const reorder = scope.run(() => useReorder({ items: () => items.value, nameOf: (i) => i.id.toUpperCase(), enabled: () => enabled.value, save }))!
    const shown = () => reorder.list.map((i) => i.id).join('')
    /** Picks a step in the move menu of `id`. */
    function choose(id: string, step: string) {
      const row = { dataset: { reorderId: id } }
      class Element {
        closest = () => row
      }
      vi.stubGlobal('Element', Element)
      reorder.listProps.onClickCapture({ target: new Element(), stopPropagation: vi.fn() } as unknown as MouseEvent)
      reorder.chooseStep(step)
    }
    return { items, enabled, pending, save, reorder, shown, choose }
  }

  it('shows the new order at once, and keeps it until the saved one arrives', async () => {
    const { items, pending, save, reorder, shown, choose } = setup(['a', 'b', 'c'])
    reorder.enter()
    choose('c', 'first')
    expect(shown()).toBe('cab')
    expect(save).toHaveBeenCalledExactlyOnceWith(['c', 'a', 'b'], 'c')
    expect(reorder.announcement).toBe('reorder.position C 1 3')

    // Something else changes before the save is through: still the new order.
    items.value = itemsOf('a', 'b', 'c')
    await nextTick()
    expect(shown()).toBe('cab')

    pending[0].resolve()
    await nextTick()
    expect(shown()).toBe('cab')
    // From here on the list is the saved one again, a change from another device included.
    items.value = itemsOf('b', 'c', 'a')
    await nextTick()
    expect(shown()).toBe('bca')
  })

  it('a second move builds on the first, and only the last one’s save settles the list', async () => {
    const { items, pending, save, reorder, shown, choose } = setup(['a', 'b', 'c'])
    reorder.enter()
    choose('a', 'later')
    choose('a', 'later')
    expect(shown()).toBe('bca')
    expect(save).toHaveBeenLastCalledWith(['b', 'c', 'a'], 'a')

    pending[0].resolve()
    await nextTick()
    items.value = itemsOf('b', 'a', 'c')
    await nextTick()
    expect(shown()).toBe('bca')
  })

  it('goes back to the saved order and says so when saving fails', async () => {
    const { pending, reorder, shown, choose } = setup(['a', 'b', 'c'])
    reorder.enter()
    choose('a', 'last')
    pending[0].reject(new Error('no space'))
    await vi.waitFor(() => expect(toasts.show).toHaveBeenCalledExactlyOnceWith({ text: 'transactions.form.saveFailed no space' }))
    expect(shown()).toBe('abc')
  })

  it('a step past the end saves nothing', () => {
    const { save, reorder, choose } = setup(['a', 'b'])
    reorder.enter()
    choose('a', 'earlier')
    choose('b', 'last')
    expect(save).not.toHaveBeenCalled()
  })

  it('has nothing to do with a single row, and ends when the profile turns read-only', async () => {
    const { items, enabled, reorder } = setup(['a'])
    expect(reorder.canReorder).toBe(false)
    reorder.enter()
    expect(reorder.active).toBe(false)

    items.value = itemsOf('a', 'b')
    reorder.enter()
    expect(reorder.active).toBe(true)
    enabled.value = false
    await nextTick()
    expect(reorder.active).toBe(false)
  })
})

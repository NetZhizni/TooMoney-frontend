import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLongPress } from '../useLongPress'

function pointer(x: number, y: number, pointerType = 'touch'): PointerEvent {
  return { clientX: x, clientY: y, pointerType } as unknown as PointerEvent
}

function contextmenu(): MouseEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  return { preventDefault: vi.fn() } as unknown as MouseEvent & { preventDefault: ReturnType<typeof vi.fn> }
}

describe('useLongPress', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    // onBeforeUnmount outside a component only warns.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('fires after the finger stays down, and swallows the click that ends the press', () => {
    const onLong = vi.fn()
    const lp = useLongPress<string>(onLong)
    lp.onPointerdown(pointer(10, 10), 'row-1')
    vi.advanceTimersByTime(449)
    expect(onLong).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onLong).toHaveBeenCalledExactlyOnceWith('row-1')

    // Held a while longer before lifting: the click is still the press's.
    vi.advanceTimersByTime(2000)
    lp.onPointerup()
    expect(lp.consumeClick()).toBe(true)
    // …but not a click long after, e.g. a keyboard Enter.
    vi.advanceTimersByTime(500)
    expect(lp.consumeClick()).toBe(false)
  })

  it('a quick tap stays a tap', () => {
    const onLong = vi.fn()
    const lp = useLongPress<string>(onLong)
    lp.onPointerdown(pointer(10, 10), 'row-1')
    vi.advanceTimersByTime(200)
    lp.onPointerup()
    vi.advanceTimersByTime(1000)
    expect(onLong).not.toHaveBeenCalled()
    expect(lp.consumeClick()).toBe(false)
  })

  it('moving past the tolerance (a scroll) cancels it', () => {
    const onLong = vi.fn()
    const lp = useLongPress<string>(onLong)
    lp.onPointerdown(pointer(10, 10), 'row-1')
    lp.onPointermove(pointer(12, 14))
    vi.advanceTimersByTime(200)
    lp.onPointermove(pointer(10, 30))
    vi.advanceTimersByTime(1000)
    expect(onLong).not.toHaveBeenCalled()
  })

  it('a mouse uses the right button instead of holding', () => {
    const onLong = vi.fn()
    const lp = useLongPress<string>(onLong)
    lp.onPointerdown(pointer(10, 10, 'mouse'), 'row-1')
    vi.advanceTimersByTime(1000)
    expect(onLong).not.toHaveBeenCalled()

    const e = contextmenu()
    lp.onContextmenu(e, 'row-1')
    expect(e.preventDefault).toHaveBeenCalled()
    expect(onLong).toHaveBeenCalledExactlyOnceWith('row-1')
  })

  it('ignores Android’s own contextmenu at the end of a long press', () => {
    const onLong = vi.fn()
    const lp = useLongPress<string>(onLong)
    lp.onPointerdown(pointer(10, 10), 'row-1')
    vi.advanceTimersByTime(600)
    const e = contextmenu()
    lp.onContextmenu(e, 'row-1')
    expect(e.preventDefault).toHaveBeenCalled()
    expect(onLong).toHaveBeenCalledOnce()
  })
})

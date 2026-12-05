import { describe, expect, it, vi } from 'vitest'
import { rubberBand, swipeDirection, useVerticalSwipe } from '../useVerticalSwipe'

function pointer(type: string, x: number, y: number, timeStamp: number, extra: Partial<PointerEvent> = {}): PointerEvent {
  return { type, pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y, timeStamp, currentTarget: null, ...extra } as unknown as PointerEvent
}

describe('rubberBand', () => {
  it('follows small moves almost 1:1 and never passes the limit', () => {
    expect(rubberBand(0)).toBe(0)
    expect(rubberBand(2, 14)).toBeCloseTo(1.87, 1)
    expect(rubberBand(500, 14)).toBeLessThan(14)
    expect(rubberBand(-500, 14)).toBeGreaterThan(-14)
  })
})

describe('swipeDirection', () => {
  it('needs enough distance, or a fast flick', () => {
    expect(swipeDirection(-10, 200)).toBeNull()
    expect(swipeDirection(-24, 600)).toBe('up')
    expect(swipeDirection(30, 600)).toBe('down')
    expect(swipeDirection(-14, 30)).toBe('up')
    expect(swipeDirection(-14, 300)).toBeNull()
  })
})

describe('useVerticalSwipe', () => {
  it('reports an upward swipe and swallows the click that follows it', () => {
    const onSwipe = vi.fn()
    const swipe = useVerticalSwipe(onSwipe)
    swipe.onPointerDown(pointer('pointerdown', 20, 20, 0))
    swipe.onPointerMove(pointer('pointermove', 20, 10, 50))
    expect(swipe.dragging.value).toBe(true)
    expect(swipe.offset.value).toBeLessThan(0)
    swipe.onPointerMove(pointer('pointermove', 21, -20, 100))
    swipe.onPointerUp(pointer('pointerup', 21, -20, 120))
    expect(onSwipe).toHaveBeenCalledWith('up')
    expect(swipe.dragging.value).toBe(false)
    expect(swipe.offset.value).toBe(0)
    expect(swipe.consumeClick()).toBe(true)
    expect(swipe.consumeClick()).toBe(false)
  })

  it('leaves a tap alone', () => {
    const onSwipe = vi.fn()
    const swipe = useVerticalSwipe(onSwipe)
    swipe.onPointerDown(pointer('pointerdown', 20, 20, 0))
    swipe.onPointerMove(pointer('pointermove', 22, 23, 40))
    swipe.onPointerUp(pointer('pointerup', 22, 23, 80))
    expect(onSwipe).not.toHaveBeenCalled()
    expect(swipe.consumeClick()).toBe(false)
  })

  it('a drag released short of a swipe neither switches nor counts as a tap', () => {
    const onSwipe = vi.fn()
    const swipe = useVerticalSwipe(onSwipe)
    swipe.onPointerDown(pointer('pointerdown', 20, 20, 0))
    swipe.onPointerMove(pointer('pointermove', 20, 30, 400))
    swipe.onPointerUp(pointer('pointerup', 20, 30, 800))
    expect(onSwipe).not.toHaveBeenCalled()
    expect(swipe.consumeClick()).toBe(true)
  })

  it('ignores a mostly sideways drag', () => {
    const onSwipe = vi.fn()
    const swipe = useVerticalSwipe(onSwipe)
    swipe.onPointerDown(pointer('pointerdown', 20, 20, 0))
    swipe.onPointerMove(pointer('pointermove', 40, 25, 40))
    swipe.onPointerMove(pointer('pointermove', 40, -40, 80))
    swipe.onPointerUp(pointer('pointerup', 40, -40, 100))
    expect(onSwipe).not.toHaveBeenCalled()
    expect(swipe.dragging.value).toBe(false)
  })

  it('ignores secondary mouse buttons', () => {
    const onSwipe = vi.fn()
    const swipe = useVerticalSwipe(onSwipe)
    swipe.onPointerDown(pointer('pointerdown', 20, 20, 0, { pointerType: 'mouse', button: 2 }))
    swipe.onPointerMove(pointer('pointermove', 20, -20, 50, { pointerType: 'mouse' }))
    swipe.onPointerUp(pointer('pointerup', 20, -20, 60, { pointerType: 'mouse' }))
    expect(onSwipe).not.toHaveBeenCalled()
  })
})

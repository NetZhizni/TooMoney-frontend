import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { haptic, hapticsEnabled, hapticsSupported, setHapticsEnabled } from '../haptics'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  }
}

describe('haptics', () => {
  let vibrate: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vibrate = vi.fn(() => true)
    vi.stubGlobal('navigator', { onLine: true, vibrate })
    vi.stubGlobal('localStorage', memoryStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    // src/test/setup.ts's navigator, which the other suites expect.
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('vibrates with the pattern of each kind', () => {
    haptic('tick')
    haptic('success')
    haptic('warning')
    expect(vibrate.mock.calls).toEqual([[8], [[10, 40, 14]], [[24, 60, 24]]])
  })

  it('is on until the user turns it off, and off blocks every call', () => {
    expect(hapticsEnabled()).toBe(true)
    setHapticsEnabled(false)
    expect(hapticsEnabled()).toBe(false)
    haptic('success')
    expect(vibrate).not.toHaveBeenCalled()
    setHapticsEnabled(true)
    haptic('tick')
    expect(vibrate).toHaveBeenCalledOnce()
  })

  it('does nothing where the browser cannot vibrate (iOS, desktop)', () => {
    vi.stubGlobal('navigator', { onLine: true })
    expect(hapticsSupported()).toBe(false)
    expect(() => haptic('warning')).not.toThrow()
  })

  it('stays on when storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    expect(() => setHapticsEnabled(false)).not.toThrow()
    expect(hapticsEnabled()).toBe(true)
  })
})

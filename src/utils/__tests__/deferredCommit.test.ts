import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDeferredCommit } from '../deferredCommit'

describe('createDeferredCommit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('commits after the delay, not before', () => {
    const commit = vi.fn()
    const deferred = createDeferredCommit<string>(commit, 5000)
    deferred.schedule('a', 'A')
    vi.advanceTimersByTime(4999)
    expect(commit).not.toHaveBeenCalled()
    expect(deferred.has('a')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(commit).toHaveBeenCalledExactlyOnceWith('A')
    expect(deferred.has('a')).toBe(false)
  })

  it('cancel drops the item, and is too late once it has been committed', () => {
    const commit = vi.fn()
    const deferred = createDeferredCommit<string>(commit, 5000)
    deferred.schedule('a', 'A')
    expect(deferred.cancel('a')).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(commit).not.toHaveBeenCalled()

    deferred.schedule('b', 'B')
    vi.advanceTimersByTime(5000)
    expect(deferred.cancel('b')).toBe(false)
    expect(commit).toHaveBeenCalledExactlyOnceWith('B')
  })

  it('a second schedule under the same key commits the first one at once', () => {
    const commit = vi.fn()
    const deferred = createDeferredCommit<string>(commit, 5000)
    deferred.schedule('a', 'first')
    vi.advanceTimersByTime(1000)
    deferred.schedule('a', 'second')
    expect(commit).toHaveBeenCalledExactlyOnceWith('first')
    vi.advanceTimersByTime(5000)
    expect(commit).toHaveBeenLastCalledWith('second')
    expect(commit).toHaveBeenCalledTimes(2)
  })

  it('flushAll commits everything now and waits for it', async () => {
    const done: string[] = []
    const deferred = createDeferredCommit<string>(async (item) => {
      await Promise.resolve()
      done.push(item)
    }, 5000)
    deferred.schedule('a', 'A')
    deferred.schedule('b', 'B')
    await deferred.flushAll()
    expect(done.sort()).toEqual(['A', 'B'])
    vi.advanceTimersByTime(10_000)
    expect(done).toHaveLength(2)
  })
})

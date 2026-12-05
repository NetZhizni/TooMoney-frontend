import { describe, expect, it } from 'vitest'
import { stepViewAs, viewAsCycle } from '../viewAsCycle'

describe('viewAsCycle', () => {
  it('lists "All", then self, then the other members in directory order', () => {
    expect(viewAsCycle('me', ['a', 'me', 'b'])).toEqual([null, 'me', 'a', 'b'])
  })

  it('still offers "All" when the family has no one but self', () => {
    expect(viewAsCycle('me', ['me'])).toEqual([null, 'me'])
    expect(viewAsCycle('me', [])).toEqual([null, 'me'])
  })
})

describe('stepViewAs', () => {
  const cycle = viewAsCycle('me', ['me', 'a', 'b'])

  it('moves forward and back one position', () => {
    expect(stepViewAs(cycle, 'me', 1)).toBe('a')
    expect(stepViewAs(cycle, 'a', 1)).toBe('b')
    expect(stepViewAs(cycle, 'a', -1)).toBe('me')
    expect(stepViewAs(cycle, 'me', -1)).toBe(null)
  })

  it('wraps around at both ends', () => {
    expect(stepViewAs(cycle, 'b', 1)).toBe(null)
    expect(stepViewAs(cycle, null, -1)).toBe('b')
  })

  it('steps from self when the viewed member is no longer in the directory', () => {
    expect(stepViewAs(cycle, 'gone', 1)).toBe('a')
    expect(stepViewAs(cycle, 'gone', -1)).toBe(null)
  })

  it('a swipe down from your own profile always lands on "All"', () => {
    expect(stepViewAs(cycle, 'me', -1)).toBe(null)
    expect(stepViewAs(viewAsCycle('me', ['me']), 'me', -1)).toBe(null)
  })

  it('toggles between self and "All" in a one-person family', () => {
    const solo = viewAsCycle('me', ['me'])
    expect(stepViewAs(solo, 'me', 1)).toBe(null)
    expect(stepViewAs(solo, null, 1)).toBe('me')
    expect(stepViewAs(solo, null, -1)).toBe('me')
  })

  it('has nothing to switch to with no one signed in', () => {
    expect(stepViewAs([], null, 1)).toBeUndefined()
  })
})

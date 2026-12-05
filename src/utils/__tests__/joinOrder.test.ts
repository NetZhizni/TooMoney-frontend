import { describe, expect, it } from 'vitest'
import { sortByJoinOrder } from '../joinOrder'

const member = (id: string, joinOrder?: number) => ({ id, displayName: id, photoUrl: null, color: '#000000', joinOrder })

describe('sortByJoinOrder', () => {
  it('lists members in the order they joined, not by id', () => {
    const sorted = sortByJoinOrder([member('amy', 1), member('mia', 2), member('zed-owner', 0)])
    expect(sorted.map((m) => m.id)).toEqual(['zed-owner', 'amy', 'mia'])
  })

  it('puts rows from before join order was stored last, in the order they came', () => {
    const sorted = sortByJoinOrder([member('old-b'), member('amy', 1), member('old-a'), member('zed-owner', 0)])
    expect(sorted.map((m) => m.id)).toEqual(['zed-owner', 'amy', 'old-b', 'old-a'])
  })
})

import { describe, expect, it } from 'vitest'
import { sortByFamilyOrder, sortByJoinOrder } from '../joinOrder'

const member = (id: string, joinOrder?: number) => ({ id, displayName: id, photoUrl: null, color: '#000000', joinOrder })
const account = (id: string, ownerId: string, order: number) => ({ id, ownerId, order })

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

describe('sortByFamilyOrder', () => {
  const family = [member('amy', 1), member('mia', 2), member('zed-owner', 0)]

  it('puts my accounts first, then the others by when their owner joined, each owner keeping their own order', () => {
    const sorted = sortByFamilyOrder(
      [account('z1', 'zed-owner', 0), account('m2', 'mia', 1), account('a1', 'amy', 0), account('m1', 'mia', 0), account('z2', 'zed-owner', 1)],
      'mia',
      family,
    )
    expect(sorted.map((a) => a.id)).toEqual(['m1', 'm2', 'z1', 'z2', 'a1'])
  })

  it('puts accounts whose owner is not in the directory last', () => {
    const sorted = sortByFamilyOrder([account('x1', 'gone', 0), account('a1', 'amy', 5), account('z1', 'zed-owner', 9)], 'amy', family)
    expect(sorted.map((a) => a.id)).toEqual(['a1', 'z1', 'x1'])
  })
})

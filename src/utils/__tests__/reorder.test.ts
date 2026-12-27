import { describe, expect, it } from 'vitest'
import { clampOffset, columnsOf, edgeScrollSpeed, itemShift, moveItem, ORDER_STEP, planOrder, rowTarget, sortByIds, stepTarget, targetIndex, type Box, type Ordered, type ReorderLayout } from '../reorder'

const rowsOf = (orders: Record<string, number>): Ordered[] => Object.entries(orders).map(([id, order]) => ({ id, order }))

/** The ids of `rows` in list order once `changes` are written. */
function idsAfter(rows: Ordered[], changes: Ordered[]): string[] {
  const written = new Map(changes.map((c) => [c.id, c.order]))
  return rows
    .map((r) => ({ id: r.id, order: written.get(r.id) ?? r.order }))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map((r) => r.id)
}

describe('moveItem / stepTarget', () => {
  it('moves both ways, leaving the source alone', () => {
    const items = ['a', 'b', 'c', 'd']
    expect(moveItem(items, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(items, 3, 1)).toEqual(['a', 'd', 'b', 'c'])
    expect(items).toEqual(['a', 'b', 'c', 'd'])
  })

  it('steps stop at the ends', () => {
    expect(stepTarget(2, 'first', 4)).toBe(0)
    expect(stepTarget(2, 'last', 4)).toBe(3)
    expect(stepTarget(0, 'earlier', 4)).toBe(0)
    expect(stepTarget(3, 'later', 4)).toBe(3)
    expect(stepTarget(1, 'later', 4)).toBe(2)
  })
})

describe('sortByIds', () => {
  it('follows the ids, with unknown items last in their own order', () => {
    const items = ['new-1', 'a', 'b', 'new-2', 'c'].map((id) => ({ id }))
    expect(sortByIds(items, ['c', 'gone', 'a', 'b']).map((i) => i.id)).toEqual(['c', 'a', 'b', 'new-1', 'new-2'])
  })
})

describe('planOrder', () => {
  it('writes only the moved record when there is room between its neighbours', () => {
    const rows = rowsOf({ a: 0, b: 1024, c: 2048 })
    expect(planOrder(rows, ['a', 'c', 'b'], 'c')).toEqual([{ id: 'c', order: 512 }])
  })

  it('writes only the moved record at either end, however tight the numbering', () => {
    const rows = rowsOf({ a: 0, b: 1, c: 2 })
    expect(planOrder(rows, ['c', 'a', 'b'], 'c')).toEqual([{ id: 'c', order: -ORDER_STEP }])
    expect(planOrder(rows, ['b', 'c', 'a'], 'a')).toEqual([{ id: 'a', order: 2 + ORDER_STEP }])
  })

  it('renumbers with room to spare when the neighbours are next to each other', () => {
    const rows = rowsOf({ a: 0, b: 1, c: 2, d: 3 })
    const changes = planOrder(rows, ['a', 'd', 'b', 'c'], 'd')
    expect(idsAfter(rows, changes)).toEqual(['a', 'd', 'b', 'c'])
    // `a` already has its number.
    expect(changes).toEqual([
      { id: 'd', order: ORDER_STEP },
      { id: 'b', order: 2 * ORDER_STEP },
      { id: 'c', order: 3 * ORDER_STEP },
    ])
  })

  it('keeps rows outside the shown list where they were when it renumbers', () => {
    // x and y are on another tab, and there's no room between a and b.
    const rows = rowsOf({ a: 0, b: 1, x: 2, c: 3, y: 4 })
    expect(idsAfter(rows, planOrder(rows, ['a', 'c', 'b'], 'c'))).toEqual(['a', 'c', 'x', 'b', 'y'])
  })

  it('sorts out equal numbers, which two devices offline at once can produce', () => {
    const rows = rowsOf({ a: 5, b: 5, c: 5 })
    expect(idsAfter(rows, planOrder(rows, ['a', 'c', 'b'], 'c'))).toEqual(['a', 'c', 'b'])
  })

  it('changes nothing when the record is already in place, or gone', () => {
    const rows = rowsOf({ a: 0, b: 1, c: 2 })
    expect(planOrder(rows, ['a', 'b', 'c'], 'b')).toEqual([])
    expect(planOrder(rows, ['gone', 'a', 'b', 'c'], 'gone')).toEqual([])
    expect(planOrder(rowsOf({ a: 0 }), ['a'], 'a')).toEqual([])
  })

  it('skips neighbours deleted meanwhile', () => {
    const rows = rowsOf({ a: 0, c: 2048, d: 4096 })
    expect(planOrder(rows, ['a', 'gone', 'd', 'c'], 'd')).toEqual([{ id: 'd', order: 1024 }])
  })

  it('holds the order through many moves into the same gap', () => {
    let rows = rowsOf({ a: 0, b: ORDER_STEP, c: 2 * ORDER_STEP, d: 3 * ORDER_STEP })
    let ids = ['a', 'b', 'c', 'd']
    for (let i = 0; i < 50; i++) {
      ids = moveItem(ids, 3, 1)
      const written = new Map(planOrder(rows, ids, ids[1]).map((c) => [c.id, c.order]))
      rows = rows.map((r) => ({ id: r.id, order: written.get(r.id) ?? r.order }))
      expect(idsAfter(rows, [])).toEqual(ids)
      expect(rows.every((r) => Number.isInteger(r.order))).toBe(true)
    }
  })
})

/** The boxes in their new order once each has moved by its shift. */
const placed = (layout: ReorderLayout, boxes: Box[], from: number, to: number) =>
  moveItem(
    boxes.map((box, index) => {
      const { x, y } = itemShift(layout, boxes, from, to, index)
      return { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y }
    }),
    from,
    to,
  )

describe('dragging along a list', () => {
  const row = (top: number, bottom: number): Box => ({ left: 16, top, right: 316, bottom })
  // Rows of 60, 100 and 60 px, 10 px apart.
  const rows = [row(0, 60), row(70, 170), row(180, 240)]
  const target = (from: number, y: number) => targetIndex('list', rows, from, { x: 0, y })

  it('takes a neighbour’s place once the leading edge passes its middle', () => {
    expect(target(0, 59)).toBe(0)
    expect(target(0, 61)).toBe(1)
    expect(target(0, 180)).toBe(2)
    expect(target(2, -59)).toBe(2)
    expect(target(2, -61)).toBe(1)
    expect(target(2, -180)).toBe(0)
  })

  it('shifts the rows into the layout the move ends in, gaps included', () => {
    expect(placed('list', rows, 0, 1)).toEqual([row(0, 100), row(110, 170), row(180, 240)])
    expect(placed('list', rows, 0, 2)).toEqual([row(0, 100), row(110, 170), row(180, 240)])
    expect(placed('list', rows, 2, 0)).toEqual([row(0, 60), row(70, 130), row(140, 240)])
    expect(placed('list', rows, 1, 1)).toEqual(rows)
  })

  it('keeps the dragged row within the list, and in its column', () => {
    expect(clampOffset(rows, 1, { x: 40, y: -500 })).toEqual({ x: 0, y: -70 })
    expect(clampOffset(rows, 1, { x: -40, y: 500 })).toEqual({ x: 0, y: 70 })
    expect(clampOffset(rows, 1, { x: 0, y: 30 })).toEqual({ x: 0, y: 30 })
  })
})

describe('dragging around a grid', () => {
  const tile = (column: number, line: number): Box => ({ left: column * 100, top: line * 120, right: column * 100 + 90, bottom: line * 120 + 110 })
  // Three in a row, and two in the last one.
  const tiles = [tile(0, 0), tile(1, 0), tile(2, 0), tile(0, 1), tile(1, 1), tile(2, 1), tile(0, 2), tile(1, 2)]

  it('takes the place it is nearest to, in any direction', () => {
    const target = (from: number, x: number, y: number) => targetIndex('grid', tiles, from, { x, y })
    expect(target(0, 49, 0)).toBe(0)
    expect(target(0, 51, 0)).toBe(1)
    expect(target(0, 0, 61)).toBe(3)
    expect(target(0, 90, 110)).toBe(4)
    expect(target(7, -90, -230)).toBe(0)
    // The empty place after the last tile: the last one's.
    expect(target(5, 0, 120)).toBe(7)
  })

  it('moves the tiles it passed by one place, around the ends of the rows', () => {
    for (const [from, to] of [[0, 4], [7, 1], [2, 3], [3, 3]]) expect(placed('grid', tiles, from, to)).toEqual(tiles)
    expect(itemShift('grid', tiles, 0, 4, 3)).toEqual({ x: 200, y: -120 })
    expect(itemShift('grid', tiles, 0, 4, 5)).toEqual({ x: 0, y: 0 })
  })

  it('works the same right to left', () => {
    const mirrored = tiles.map((box) => ({ ...box, left: 290 - box.right, right: 290 - box.left }))
    expect(targetIndex('grid', mirrored, 0, { x: -51, y: 0 })).toBe(1)
    expect(placed('grid', mirrored, 0, 4)).toEqual(mirrored)
  })

  it('keeps the dragged tile within the grid', () => {
    expect(clampOffset(tiles, 4, { x: -500, y: 500 })).toEqual({ x: -100, y: 120 })
    expect(clampOffset(tiles, 4, { x: 500, y: -500 })).toEqual({ x: 100, y: -120 })
  })

  it('steps a row up or down with the arrows', () => {
    expect(columnsOf(tiles)).toBe(3)
    expect(columnsOf(tiles.slice(0, 2))).toBe(2)
    expect(rowTarget(4, 'up', 3, 8)).toBe(1)
    expect(rowTarget(1, 'up', 3, 8)).toBe(1)
    expect(rowTarget(1, 'down', 3, 8)).toBe(4)
    // Nothing right under it, but there is a row below.
    expect(rowTarget(5, 'down', 3, 8)).toBe(7)
    expect(rowTarget(6, 'down', 3, 8)).toBe(6)
  })
})

describe('edgeScrollSpeed', () => {
  it('scrolls only near an edge, faster the closer', () => {
    expect(edgeScrollSpeed(300, 100, 700)).toBe(0)
    expect(edgeScrollSpeed(690, 100, 700)).toBeGreaterThan(edgeScrollSpeed(660, 100, 700))
    expect(edgeScrollSpeed(660, 100, 700)).toBeGreaterThan(0)
    expect(edgeScrollSpeed(110, 100, 700)).toBeLessThan(0)
    // Past the edge: full speed, no more.
    expect(edgeScrollSpeed(900, 100, 700)).toBe(edgeScrollSpeed(700, 100, 700))
  })
})

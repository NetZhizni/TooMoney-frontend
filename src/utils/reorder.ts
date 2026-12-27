/**
 * Manual order of a list (accounts, categories): the arithmetic behind
 * composables/useReorder.ts's drag, and what a move writes to the records'
 * `order`. No DOM and no database here.
 */

/** The gap left between neighbours' `order`, so a later move fits between two of them and rewrites one record. */
export const ORDER_STEP = 1024

export interface Ordered {
  id: string
  order: number
}

export type ReorderStep = 'first' | 'earlier' | 'later' | 'last'

/** `items` with the one at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const moved = [...items]
  moved.splice(to, 0, ...moved.splice(from, 1))
  return moved
}

/** Where a step (the move menu, the arrow keys) takes the item at `from` in a list of `length`. */
export function stepTarget(from: number, step: ReorderStep, length: number): number {
  switch (step) {
    case 'first':
      return 0
    case 'earlier':
      return Math.max(0, from - 1)
    case 'later':
      return Math.min(length - 1, from + 1)
    case 'last':
      return length - 1
  }
}

/**
 * `items` in the order of `ids`, whatever their own `order` says: what the
 * list shows from the moment a row is dropped until the saved order comes
 * back. An item `ids` doesn't know (just arrived from another device) goes last.
 */
export function sortByIds<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const ranks = new Map(ids.map((id, index) => [id, index]))
  const rankOf = (item: T) => ranks.get(item.id) ?? ids.length
  return [...items].sort((a, b) => rankOf(a) - rankOf(b))
}

/** The order the lists show: by `order`, and by id (when it was made) between equal ones, as Dexie hands them back. */
function byOrder(a: Ordered, b: Ordered): number {
  return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * The new `order` values that put `movedId` where `ids` has it. `ids` is the
 * list as shown after the move; `rows` is everything that shares its
 * numbering, which can be more (accounts of the other types, archived ones).
 *
 * Usually that's one record: the moved one goes halfway between its
 * neighbours. Every write sends the whole record and the last one wins, so
 * the fewer records a move touches, the less it can undo of what another
 * device changed meanwhile. Only when there's no room left between the
 * neighbours (or their numbers don't match what's shown) is everything
 * renumbered, ORDER_STEP apart; rows outside `ids` keep their places.
 *
 * Empty when nothing has to change, or `movedId` is gone.
 */
export function planOrder(rows: readonly Ordered[], ids: readonly string[], movedId: string): Ordered[] {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const moved = byId.get(movedId)
  // Without the ones deleted since the list was drawn.
  const shown = ids.filter((id) => byId.has(id))
  const at = shown.indexOf(movedId)
  if (!moved || at === -1) return []

  const before = at > 0 ? byId.get(shown[at - 1])! : null
  const after = at < shown.length - 1 ? byId.get(shown[at + 1])! : null
  if ((!before || before.order < moved.order) && (!after || moved.order < after.order)) return []
  if (!before) return [{ id: movedId, order: after!.order - ORDER_STEP }]
  if (!after) return [{ id: movedId, order: before.order + ORDER_STEP }]
  if (after.order - before.order >= 2) return [{ id: movedId, order: Math.floor((before.order + after.order) / 2) }]

  const inList = new Set(shown)
  let next = 0
  const sequence = [...rows].sort(byOrder).map((row) => (inList.has(row.id) ? byId.get(shown[next++])! : row))
  return sequence.map((row, index) => ({ id: row.id, order: index * ORDER_STEP })).filter(({ id, order }) => byId.get(id)!.order !== order)
}

/** How the items lie: one under another, or in rows of equal tiles. */
export type ReorderLayout = 'list' | 'grid'

/** An item's place in the scrolled content's coordinates, before anything moved. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Offset {
  x: number
  y: number
}

/** `offset` kept to where the item at `from` stays within the area the items take up. In a list that leaves no room sideways. */
export function clampOffset(boxes: readonly Box[], from: number, offset: Offset): Offset {
  const own = boxes[from]
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
  return {
    x: clamp(offset.x, Math.min(...boxes.map((b) => b.left)) - own.left, Math.max(...boxes.map((b) => b.right)) - own.right),
    y: clamp(offset.y, Math.min(...boxes.map((b) => b.top)) - own.top, Math.max(...boxes.map((b) => b.bottom)) - own.bottom),
  }
}

/**
 * The index the item at `from` takes when dragged by `offset`. In a list,
 * whose rows differ in height: past every row whose middle its leading edge
 * has crossed. In a grid: the place whose center it's nearest to.
 */
export function targetIndex(layout: ReorderLayout, boxes: readonly Box[], from: number, offset: Offset): number {
  const own = boxes[from]
  if (layout === 'grid') {
    const distance = (box: Box) => Math.hypot(own.left + own.right + 2 * offset.x - box.left - box.right, own.top + own.bottom + 2 * offset.y - box.top - box.bottom)
    return boxes.reduce((nearest, box, index) => (distance(box) < distance(boxes[nearest]) ? index : nearest), from)
  }
  const middle = (index: number) => (boxes[index].top + boxes[index].bottom) / 2
  let to = from
  while (to + 1 < boxes.length && own.bottom + offset.y > middle(to + 1)) to++
  while (to > 0 && own.top + offset.y < middle(to - 1)) to--
  return to
}

/** How far the item at `index` moves when the one at `from` goes to `to`: the dragged one to its new place, the ones it passed out of its way. */
export function itemShift(layout: ReorderLayout, boxes: readonly Box[], from: number, to: number, index: number): Offset {
  const passed = index > from && index <= to ? -1 : index >= to && index < from ? 1 : 0
  if (layout === 'grid') {
    // Tiles are all one size, so each lands exactly on the place it takes.
    const place = boxes[index === from ? to : index + passed]
    return { x: place.left - boxes[index].left, y: place.top - boxes[index].top }
  }
  if (index === from) return { x: 0, y: to > from ? boxes[to].bottom - boxes[from].bottom : boxes[to].top - boxes[from].top }
  if (passed < 0) return { x: 0, y: boxes[from].top - boxes[from + 1].top }
  if (passed > 0) return { x: 0, y: boxes[from].bottom - boxes[from - 1].bottom }
  return { x: 0, y: 0 }
}

/** How many tiles a grid has in a row. */
export function columnsOf(boxes: readonly Box[]): number {
  const next = boxes.findIndex((box) => box.top >= boxes[0].bottom)
  return next === -1 ? boxes.length : next
}

/** Where the up and down arrows take the tile at `from`: to the same column of the next row, or to the very end when that row is too short. */
export function rowTarget(from: number, direction: 'up' | 'down', columns: number, length: number): number {
  if (direction === 'up') return from >= columns ? from - columns : from
  if (from + columns < length) return from + columns
  const row = (index: number) => Math.floor(index / columns)
  return row(from) < row(length - 1) ? length - 1 : from
}

/** How close (px) to the scroll area's edge a dragged row starts scrolling it. */
const EDGE_ZONE = 56
/** Scroll speed (px/ms) at the very edge. */
const EDGE_SPEED = 0.8

/** Scroll speed (px/ms, negative is up) for a pointer at `pos` over an area from `start` to `end`: faster the closer to its edge. */
export function edgeScrollSpeed(pos: number, start: number, end: number): number {
  const share = (distance: number) => Math.min(1, Math.max(0, 1 - distance / EDGE_ZONE))
  return EDGE_SPEED * (share(end - pos) - share(pos - start))
}

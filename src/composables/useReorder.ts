import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useLongPress } from './useLongPress'
import { usePageMode } from './usePageMode'
import { useToastsStore } from '../stores/toasts'
import { DUR_BASE_MS, motionMs } from '../utils/motion'
import { haptic } from '../utils/haptics'
import { clampOffset, columnsOf, edgeScrollSpeed, itemShift, moveItem, rowTarget, sortByIds, stepTarget, targetIndex, type Box, type Offset, type ReorderLayout, type ReorderStep } from '../utils/reorder'
import { t } from '../i18n'

/** How far (px) a pointer on a handle travels before it drags: less is still a tap, which opens the move menu. */
const DRAG_START_PX = 4
/** How long (ms) after a drop a `click` still belongs to the drag. */
const CLICK_GRACE_MS = 400

export interface ReorderOptions<T> {
  /** The list in its saved order. */
  items: () => readonly T[]
  /** A list of rows unless said otherwise. A grid's tiles are all one size. */
  layout?: ReorderLayout
  /** What a row is called, for the move menu and screen readers. */
  nameOf: (item: T) => string
  /** Whether the user may change the order at all (not while viewing another profile). Turning false ends the mode. */
  enabled: () => boolean
  /** Saves a move: `ids` is the list after it. */
  save: (ids: string[], movedId: string) => Promise<void>
}

/** A pointer held down on a row. */
interface Press {
  id: string
  pointerId: number
  row: HTMLElement
  list: HTMLElement
  startX: number
  startY: number
  x: number
  y: number
  /** It has picked the row up, so the click it ends with isn't a tap. */
  dragged: boolean
}

interface Drag {
  press: Press
  rows: HTMLElement[]
  boxes: Box[]
  from: number
  to: number
  scroller: HTMLElement
  /** Where in the scrolled content the row was picked up. */
  grabbedAt: Offset
}

/**
 * Where a row lies among the others. Its place in the layout and not its
 * bounding rect, which a press (scaled down) or a move still being animated
 * would throw off.
 */
function boxOf(el: HTMLElement): Box {
  return { left: el.offsetLeft, top: el.offsetTop, right: el.offsetLeft + el.offsetWidth, bottom: el.offsetTop + el.offsetHeight }
}

/** The element that scrolls `el`. */
function scrollerOf(el: HTMLElement): HTMLElement {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node
  }
  return document.documentElement
}

/**
 * Lets the user put a list (or a grid of tiles) in an order of their own. One
 * instance serves one list: v-bind `listProps` on its <TransitionGroup>,
 * render `list` instead of the items, and give each row
 * `:data-reorder-id="item.id"` and, while the mode is on, a
 * `data-reorder-handle`. <ReorderControls> goes under the list, and the page's
 * <PageFab> gets the instance too: "Change order" in its menu, and "Done".
 *
 * A long press on a row turns the mode on and picks the row up in the same
 * gesture. While it's on, a row is dragged by its handle at once (with a
 * mouse, by any part of it), a tap opens the move menu instead of the row,
 * and the arrow keys move the focused one. Every move is saved as it's made;
 * "Done", Back and Esc only end the mode.
 *
 * During a drag nothing in the DOM changes places: rows are offset with the
 * CSS `translate` property, straight on their elements, and the new order is
 * rendered once the dropped row has settled. `translate` and not
 * `transform`, which <TransitionGroup>'s own move animation writes to.
 */
export function useReorder<T extends { id: string }>(options: ReorderOptions<T>) {
  const layout = options.layout ?? 'list'
  const active = ref(false)
  // The row the move menu is open for.
  const menuId = ref<string | null>(null)
  // What was last moved where, for screen readers.
  const announcement = ref('')
  // Off while a drag starts and lands: its rows are already where the new order puts them.
  const animateMoves = ref(true)

  // The list as it was when a row was picked up, so nothing arriving from another device moves it meanwhile.
  const held = shallowRef<readonly T[] | null>(null)
  // The order after a move, until the saved one comes back through `items`.
  const moved = shallowRef<string[] | null>(null)
  const list = computed<readonly T[]>(() => held.value ?? (moved.value ? sortByIds(options.items(), moved.value) : options.items()))

  const canReorder = computed(() => options.enabled() && options.items().length > 1)

  function enter() {
    if (canReorder.value) active.value = true
  }

  function exit() {
    cancelDrag()
    active.value = false
    menuId.value = null
    announcement.value = ''
  }

  // Esc puts back a row being dragged, then ends the mode.
  usePageMode(active, exit, () => {
    if (drag) cancelDrag()
    else exit()
  })
  watch(options.enabled, (enabled) => {
    if (!enabled) exit()
  })

  // ---------- Saving ----------
  let saves = 0
  // The last move is saved, and `items` hasn't shown it yet.
  let awaitingSaved = false

  async function commit(ids: string[], movedId: string) {
    const turn = ++saves
    awaitingSaved = false
    moved.value = ids
    const item = options.items().find((i) => i.id === movedId)
    if (item) announcement.value = t('reorder.position', { name: options.nameOf(item), position: ids.indexOf(movedId) + 1, total: ids.length })
    try {
      await options.save(ids, movedId)
    } catch (error) {
      useToastsStore().show({ text: t('transactions.form.saveFailed', { message: (error as Error)?.message ?? String(error) }) })
      if (turn === saves) moved.value = null
      return
    }
    if (turn !== saves) return
    if (options.items().every((item, index) => item.id === ids[index])) moved.value = null
    else awaitingSaved = true
  }

  watch(options.items, () => {
    if (!awaitingSaved) return
    awaitingSaved = false
    moved.value = null
  })

  /** Moves a row without dragging it: the move menu and the arrow keys. */
  async function move(id: string, targetFor: (from: number, length: number) => number) {
    settle()
    const ids = list.value.map((item) => item.id)
    const from = ids.indexOf(id)
    if (from === -1) return
    const to = targetFor(from, ids.length)
    if (to === from) return
    const focused = document.activeElement
    void commit(moveItem(ids, from, to), id)
    // Moving a row in the DOM takes the focus off it.
    if (!(focused instanceof HTMLElement) || !focused.closest('[data-reorder-id]')) return
    await nextTick()
    if (focused.isConnected) focused.focus()
  }

  function chooseStep(step: string) {
    const id = menuId.value
    menuId.value = null
    if (id) void move(id, (from, length) => stepTarget(from, step as ReorderStep, length))
  }

  /** Where a key takes a row, or null for a key that moves nothing. */
  function keyTarget(key: string, listEl: HTMLElement): ((from: number, length: number) => number) | null {
    const step = (name: ReorderStep) => (from: number, length: number) => stepTarget(from, name, length)
    if (key === 'Home') return step('first')
    if (key === 'End') return step('last')
    if (layout === 'list') return key === 'ArrowUp' ? step('earlier') : key === 'ArrowDown' ? step('later') : null
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const forward = getComputedStyle(listEl).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
      return step(key === forward ? 'later' : 'earlier')
    }
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return null
    const columns = columnsOf([...listEl.querySelectorAll<HTMLElement>('[data-reorder-id]')].map(boxOf))
    return (from, length) => rowTarget(from, key === 'ArrowUp' ? 'up' : 'down', columns, length)
  }

  // ---------- Dragging ----------
  let press: Press | null = null
  // The press is on a handle, or by a mouse: it drags as soon as it moves.
  let armed = false
  let drag: Drag | null = null
  let settling: Drag | null = null
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let frame = 0
  let lastFrameAt = 0
  let swallowClickUntil = 0

  // The payload is null for a mouse's right-click, which only turns the mode on.
  const longPress = useLongPress<Press | null>((p) => {
    enter()
    if (p) void pickUp(p)
  })

  async function pickUp(p: Press) {
    p.dragged = true
    animateMoves.value = false
    held.value = list.value
    // The mode's own changes to the rows (their handles) come first: they can change a row's height.
    await nextTick()
    const ids = held.value.map((item) => item.id)
    const elements = new Map([...p.list.querySelectorAll<HTMLElement>('[data-reorder-id]')].map((el) => [el.dataset.reorderId, el]))
    const rows = ids.map((id) => elements.get(id)).filter((el) => el !== undefined)
    const from = ids.indexOf(p.id)
    if (press !== p || from === -1 || rows.length !== ids.length) return release()

    const scroller = scrollerOf(p.list)
    drag = { press: p, rows, boxes: rows.map(boxOf), from, to: from, scroller, grabbedAt: { x: p.x, y: p.y + scroller.scrollTop } }
    p.list.dataset.reordering = ''
    p.row.dataset.reorderLifted = ''
    try {
      // A mouse that leaves the list keeps dragging.
      p.row.setPointerCapture(p.pointerId)
    } catch {
      // The pointer is gone already: its pointerup or pointercancel ends the drag.
    }
    lastFrameAt = performance.now()
    frame = requestAnimationFrame(onFrame)
  }

  function place(el: HTMLElement, { x, y }: Offset) {
    el.style.translate = `${x}px ${y}px`
  }

  /** Puts the rows where the pointer has them. */
  function follow() {
    if (!drag) return
    const { press: p, rows, boxes, from, scroller, grabbedAt } = drag
    const offset = clampOffset(boxes, from, { x: p.x - grabbedAt.x, y: p.y + scroller.scrollTop - grabbedAt.y })
    place(p.row, offset)
    const to = targetIndex(layout, boxes, from, offset)
    if (to === drag.to) return
    drag.to = to
    rows.forEach((el, index) => {
      if (index !== from) place(el, itemShift(layout, boxes, from, to, index))
    })
  }

  /** Scrolls the list while the row is held near its edge. */
  function onFrame(now: number) {
    if (!drag) return
    const { press: p, scroller } = drag
    const area = scroller.getBoundingClientRect()
    const speed = edgeScrollSpeed(p.y, area.top, area.bottom)
    if (speed) {
      scroller.scrollTop += speed * Math.min(32, now - lastFrameAt)
      follow()
    }
    lastFrameAt = now
    frame = requestAnimationFrame(onFrame)
  }

  /** Lets go of the row: it slides into its new place (back into its old one with `keep` false), and then the new order is rendered. */
  function drop(keep: boolean) {
    if (!drag) return
    settling = drag
    drag = null
    cancelAnimationFrame(frame)
    const { press: p, rows, boxes, from } = settling
    const to = keep ? settling.to : from
    rows.forEach((el, index) => place(el, itemShift(layout, boxes, from, to, index)))
    delete p.row.dataset.reorderLifted
    p.row.dataset.reorderDropped = ''
    if (to !== from) void commit(moveItem(held.value!.map((item) => item.id), from, to), p.id)
    settleTimer = setTimeout(settle, motionMs(DUR_BASE_MS))
  }

  function cancelDrag() {
    drop(false)
  }

  /** The dropped row has landed (or there's no more time to wait for it): from offsets to the real order, in one frame. */
  function settle() {
    if (!settling) return
    clearTimeout(settleTimer)
    const { press: p, rows } = settling
    settling = null
    for (const el of rows) el.style.translate = ''
    delete p.row.dataset.reorderDropped
    delete p.list.dataset.reordering
    release()
  }

  function release() {
    held.value = null
    void nextTick(() => {
      if (!drag && !held.value) animateMoves.value = true
    })
  }

  function rowOf(e: Event): HTMLElement | null {
    return e.target instanceof Element ? e.target.closest<HTMLElement>('[data-reorder-id]') : null
  }

  function onPointerdown(e: PointerEvent) {
    if (!canReorder.value || drag || !e.isPrimary || e.button !== 0) return
    const row = rowOf(e)
    if (!row) return
    settle()
    press = { id: row.dataset.reorderId!, pointerId: e.pointerId, row, list: e.currentTarget as HTMLElement, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, dragged: false }
    armed = active.value && (e.pointerType === 'mouse' || (e.target as Element).closest('[data-reorder-handle]') !== null)
    if (!armed) longPress.onPointerdown(e, press)
  }

  function onPointermove(e: PointerEvent) {
    if (!press || e.pointerId !== press.pointerId) return
    press.x = e.clientX
    press.y = e.clientY
    if (drag) follow()
    else if (!armed) longPress.onPointermove(e)
    else if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) > DRAG_START_PX) {
      armed = false
      haptic('tick')
      void pickUp(press)
    }
  }

  function onPointerEnd(e: PointerEvent, keep: boolean) {
    if (!press || e.pointerId !== press.pointerId) return
    longPress.onPointerup()
    if (press.dragged) swallowClickUntil = performance.now() + CLICK_GRACE_MS
    drop(keep)
    press = null
    armed = false
  }

  const handlers = {
    onPointerdown,
    onPointermove,
    onPointerup: (e: PointerEvent) => onPointerEnd(e, true),
    onPointercancel: (e: PointerEvent) => onPointerEnd(e, false),
    // Holding the row must not turn into a scroll. Not passive (Vue's default), or it couldn't say so.
    onTouchmove(e: TouchEvent) {
      if ((drag || held.value) && e.cancelable) e.preventDefault()
    },
    onContextmenu(e: MouseEvent) {
      if (!rowOf(e)) return
      if (active.value) e.preventDefault()
      else if (canReorder.value) longPress.onContextmenu(e, null)
    },
    // Before the row's own click: that would open it.
    onClickCapture(e: MouseEvent) {
      const row = rowOf(e)
      if (!row) return
      if (performance.now() < swallowClickUntil || longPress.consumeClick()) e.stopPropagation()
      else if (active.value) {
        e.stopPropagation()
        if (canReorder.value) menuId.value = row.dataset.reorderId!
      }
    },
    onKeydown(e: KeyboardEvent) {
      const row = rowOf(e)
      if (!active.value || drag || !row || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const target = keyTarget(e.key, e.currentTarget as HTMLElement)
      if (!target) return
      e.preventDefault()
      void move(row.dataset.reorderId!, target)
    },
  }

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    clearTimeout(settleTimer)
    drag = null
    press = null
  })

  const menu = computed(() => {
    const index = list.value.findIndex((item) => item.id === menuId.value)
    if (index === -1) return null
    return { name: options.nameOf(list.value[index]), isFirst: index === 0, isLast: index === list.value.length - 1 }
  })

  return {
    layout,
    /** The mode is on. */
    get active() {
      return active.value
    },
    /** There's something to put in order, and the user may. */
    get canReorder() {
      return canReorder.value
    },
    /** The items in the order to render them. */
    get list() {
      return list.value
    },
    /** The row the move menu is open for: its name, and whether it's at either end. */
    get menu() {
      return menu.value
    },
    get announcement() {
      return announcement.value
    },
    /** To v-bind on the list element. */
    get listProps() {
      return { ...handlers, 'data-reorder': active.value ? 'on' : undefined, moveClass: animateMoves.value ? undefined : 'reorder-still' }
    },
    enter,
    exit,
    chooseStep,
    closeMenu() {
      menuId.value = null
    },
  }
}

export type Reorder = Pick<ReturnType<typeof useReorder>, 'layout' | 'active' | 'canReorder' | 'menu' | 'announcement' | 'enter' | 'exit' | 'chooseStep' | 'closeMenu'>

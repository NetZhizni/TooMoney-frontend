import { describe, expect, test } from 'vitest'
import { createModalHistory, modalDepthOf, MODAL_DEPTH_KEY, type HistoryLike, type PopStateLike } from '../modalHistory'

type Entry = Record<string, unknown>

/**
 * A window's history the way a browser keeps it: entries, the one it's on,
 * and popstate dispatched later (a task of its own, as in a browser) to capture
 * listeners first. The non-capture listener stands in for the router's,
 * noting every popstate that reaches it.
 */
class FakeWindow {
  entries: Entry[]
  index: number
  goCalls: number[] = []
  routerHeard: Entry[] = []
  private listeners: { listener: (event: PopStateLike) => void; capture: boolean }[] = []

  constructor(entries: Entry[] = [{ position: 0 }], index = entries.length - 1) {
    this.entries = entries
    this.index = index
    this.addEventListener('popstate', (event) => this.routerHeard.push(event.state as Entry), false)
  }

  readonly history: HistoryLike = ((win: FakeWindow) => ({
    get state(): unknown {
      return win.entries[win.index]
    },
    pushState(data: unknown) {
      win.entries.splice(win.index + 1)
      win.entries.push(structuredClone(data) as Entry)
      win.index++
    },
    replaceState(data: unknown) {
      win.entries[win.index] = structuredClone(data) as Entry
    },
    go(delta: number) {
      win.goCalls.push(delta)
      win.traverse(delta)
    },
  }))(this)

  addEventListener(_type: 'popstate', listener: (event: PopStateLike) => void, capture: boolean) {
    this.listeners.push({ listener, capture })
  }

  /** The browser's Back (-1) or Forward (+1) button. */
  traverse(delta: number) {
    setImmediate(() => {
      const to = this.index + delta
      if (to < 0 || to >= this.entries.length) return
      this.index = to
      let stopped = false
      const event = { state: this.entries[to], stopImmediatePropagation: () => (stopped = true) }
      for (const { listener } of [...this.listeners].sort((a, b) => Number(b.capture) - Number(a.capture))) {
        listener(event)
        if (stopped) break
      }
    })
  }

  /** vue-router's push: the next position, on top of whatever entry history is on. */
  routerPush() {
    const position = (this.entries[this.index].position as number) + 1
    this.entries.splice(this.index + 1)
    this.entries.push({ position })
    this.index++
  }
}

/**
 * Lets popstate, and the syncs and go()s it starts, all run: each go() is a
 * task of its own, so a chain of them needs a turn of the event loop apiece.
 */
async function settle() {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve))
}

function setup(win = new FakeWindow()) {
  let open = 0
  let refuse = false
  const closeCalls: number[] = []
  const modals = createModalHistory({
    history: win.history,
    target: win,
    openCount: () => open,
    closeAbove: (depth) => {
      closeCalls.push(depth)
      if (refuse) return
      open = depth
      modals.update() // what useModalTopmost's watcher does once a popup closes
    },
    defer: (fn) => queueMicrotask(fn),
  })
  return {
    win,
    modals,
    closeCalls,
    setOpen(n: number) {
      open = n
      modals.update()
    },
    get open() {
      return open
    },
    refuseToClose() {
      refuse = true
    },
  }
}

describe('modal history', () => {
  test('a popup gets an entry of its own at the page’s position; Back closes it, unheard by the router', async () => {
    const t = setup()
    t.setOpen(1)
    await settle()
    expect(t.win.entries).toEqual([
      { position: 0, [MODAL_DEPTH_KEY]: 0 },
      { position: 0, [MODAL_DEPTH_KEY]: 1 },
    ])
    expect(t.win.index).toBe(1)

    t.win.traverse(-1)
    await settle()
    expect(t.closeCalls).toEqual([0])
    expect(t.open).toBe(0)
    expect(t.win.index).toBe(0)
    expect(t.win.routerHeard).toEqual([])
  })

  test('a popup closed any other way takes its entry back, closing nothing else', async () => {
    const t = setup()
    t.setOpen(1)
    await settle()
    t.setOpen(0)
    await settle()
    expect(t.win.index).toBe(0)
    expect(t.win.goCalls).toEqual([-1])
    expect(t.closeCalls).toEqual([])
    expect(t.win.routerHeard).toEqual([])
  })

  test('a page pushed right after a popup closes lands on the page’s entry, not on the popup’s', async () => {
    const t = setup()
    t.setOpen(1)
    await settle()
    t.setOpen(0)
    await t.modals.settled() // the router's guard
    t.win.routerPush()
    t.modals.pageChanged()
    await settle()
    expect(t.win.entries.map((e) => [e.position, modalDepthOf(e)])).toEqual([
      [0, 0],
      [1, 0],
    ])

    // Back to the page before: a page change, the router's.
    t.win.traverse(-1)
    await settle()
    expect(t.win.index).toBe(0)
    expect(t.win.routerHeard).toHaveLength(1)
  })

  test('popups stacked get an entry each, and closing them together is one step back', async () => {
    const t = setup()
    t.setOpen(2)
    await settle()
    expect(t.win.entries.map(modalDepthOf)).toEqual([0, 1, 2])
    t.setOpen(0)
    await settle()
    expect(t.win.goCalls).toEqual([-2])
    expect(t.win.index).toBe(0)
  })

  test('Back closes only the topmost of stacked popups', async () => {
    const t = setup()
    t.setOpen(2)
    await settle()
    t.win.traverse(-1)
    await settle()
    expect(t.closeCalls).toEqual([1])
    expect(t.open).toBe(1)
    expect(t.win.index).toBe(1)
  })

  test('a popup that won’t close (a busy confirm dialog) gets its entry back', async () => {
    const t = setup()
    t.refuseToClose()
    t.setOpen(1)
    await settle()
    t.win.traverse(-1)
    await settle()
    expect(t.closeCalls).toEqual([0])
    expect(t.win.index).toBe(1)
    expect(modalDepthOf(t.win.entries[1])).toBe(1)
    expect(t.win.routerHeard).toEqual([])
  })

  test('reloaded on a popup’s entry, it steps back to the page’s own', async () => {
    const t = setup(
      new FakeWindow([
        { position: 0, [MODAL_DEPTH_KEY]: 0 },
        { position: 0, [MODAL_DEPTH_KEY]: 1 },
      ]),
    )
    await settle()
    expect(t.win.index).toBe(0)
    expect(t.win.routerHeard).toEqual([])
  })

  test('Back onto a page left with a popup open steps off that popup’s entry', async () => {
    const t = setup()
    t.setOpen(1)
    await settle()
    // A page pushed while the popup was still open: its entry stays under the new page.
    t.win.routerPush()
    t.modals.pageChanged()
    await settle()
    expect(t.win.entries.map((e) => [e.position, modalDepthOf(e)])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ])
    t.setOpen(0)
    await settle()
    expect(t.win.index).toBe(2)

    t.win.traverse(-1)
    await settle()
    expect(t.win.routerHeard).toHaveLength(1) // the page change
    expect(t.win.index).toBe(0) // and on past the old popup's entry, unheard
  })

  test('Forward onto a closed popup’s entry goes back again', async () => {
    const t = setup()
    t.setOpen(1)
    await settle()
    t.win.traverse(-1)
    await settle()
    t.win.traverse(1)
    await settle()
    expect(t.win.index).toBe(0)
    expect(t.open).toBe(0)
    expect(t.win.routerHeard).toEqual([])
  })

  test('a navigation with nothing open goes ahead at once', async () => {
    const t = setup()
    await settle()
    let done = false
    void t.modals.settled().then(() => (done = true))
    await Promise.resolve()
    expect(done).toBe(true)
  })
})

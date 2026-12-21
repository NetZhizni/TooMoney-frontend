import { describe, expect, it } from 'vitest'
import { MAX_PARTS, MAX_SIDE, planReceiptParts, quietestRow, rowInk } from '../receiptParts'

describe('planReceiptParts', () => {
  it('leaves a photo of an ordinary receipt in one piece', () => {
    expect(planReceiptParts(3000, 4000)).toBeNull()
    expect(planReceiptParts(1000, 2500)).toBeNull()
  })

  it('cuts a long screenshot into parts about as tall as a photo, at full width', () => {
    const plan = planReceiptParts(1179, 11145)!
    expect(plan.cuts).toHaveLength(6) // 7 parts
    expect(plan.cuts[0]).toBe(Math.round(11145 / 7))
    expect(plan.scale).toBeGreaterThan(0.8)
    expect((11145 / 7 + 2 * plan.slack) * plan.scale).toBeLessThanOrEqual(MAX_SIDE)
  })

  it('caps the number of parts, and scales taller ones down to fit', () => {
    const plan = planReceiptParts(1000, 40_000)!
    expect(plan.cuts).toHaveLength(MAX_PARTS - 1)
    expect((40_000 / MAX_PARTS + 2 * plan.slack) * plan.scale).toBeLessThanOrEqual(MAX_SIDE)
  })

  it('never scales a narrow photo up', () => {
    expect(planReceiptParts(300, 3000)!.scale).toBe(1)
  })

  it('keeps every cut inside the photo and apart from the next one', () => {
    for (const [width, height] of [[1179, 11145], [800, 2100], [1080, 30_000]]) {
      const { cuts, slack } = planReceiptParts(width, height)!
      const bounds = [0, ...cuts, height]
      for (let i = 1; i < bounds.length; i++) expect(bounds[i] - bounds[i - 1]).toBeGreaterThan(2 * slack)
    }
  })
})

describe('rowInk and quietestRow', () => {
  // A strip 4 px wide: white paper, with text (black and white pixels) on the given rows.
  function strip(rows: number, textRows: number[]): Uint8ClampedArray {
    const data = new Uint8ClampedArray(rows * 4 * 4).fill(255)
    for (const y of textRows) {
      for (const x of [0, 2]) data.fill(0, (y * 4 + x) * 4, (y * 4 + x) * 4 + 3)
    }
    return data
  }

  it('finds nothing printed on blank rows and something on rows with text', () => {
    const ink = rowInk(strip(3, [1]), 4)
    expect(ink[0]).toBe(0)
    expect(ink[1]).toBeGreaterThan(100)
    expect(ink[2]).toBe(0)
  })

  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

  it('cuts in the gap between lines nearest to the even spot, clear of the text', () => {
    // Text on rows 0–5 and 18–23, gaps at 6–17 and 24–35.
    const ink = rowInk(strip(36, [...range(0, 5), ...range(18, 23)]), 4)
    expect(quietestRow(ink, 20)).toBe(13) // 4 rows clear of the line below
    expect(quietestRow(ink, 25)).toBe(28) // and of the line above
    expect(quietestRow(ink, 11)).toBe(11)
  })

  it('takes the faintest stretch when every row has something on it, 4 rows inside it', () => {
    const ink = range(0, 29).map((y) => (y >= 8 && y <= 18 ? 1 : 5))
    expect(quietestRow(ink, 0)).toBe(12)
    expect(quietestRow(ink, 29)).toBe(14)
  })

  it('never cuts closer than 4 rows to the ends of the strip, past which nothing is known', () => {
    expect(quietestRow(range(0, 19).map((y) => (y < 5 ? 0 : 9)), 0)).toBe(4)
  })
})

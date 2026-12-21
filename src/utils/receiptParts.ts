/**
 * How a receipt photo is cut for the scan (see utils/imageCompress.ts's
 * receiptImages). Gemini sees every image at about the same size, so a long
 * receipt in one picture (a screenshot from a store's app is easily
 * 1179×11145) is shrunk until its text is a few pixels high, and amounts get
 * misread. Such a receipt goes as parts instead, top to bottom, each about as
 * tall as a photo of a short receipt, and each cut falls between two lines.
 */

/** The longest side of an image sent to the scan. */
export const MAX_SIDE = 1600
/** A part's height / width. */
const PART_ASPECT = 1.4
/** A receipt taller than this (height / width) is cut into parts. */
const MIN_ASPECT_TO_CUT = 2.5
/** The most parts. A longer receipt gets taller parts, scaled down to fit. */
export const MAX_PARTS = 8
/**
 * How far a cut may move from its even spot to fall between two lines, as a
 * share of a part's height: a line of a receipt takes 3–4 % of it, so there
 * is always a gap this close.
 */
const CUT_SLACK = 0.06

export interface PartsPlan {
  /** Applied to every part. */
  scale: number
  /** The even spots to cut at, in source pixels from the top. */
  cuts: number[]
  /** How far each cut may move up or down, in source pixels. */
  slack: number
}

/** How to cut a `width`×`height` photo, or null when it goes in one piece. */
export function planReceiptParts(width: number, height: number): PartsPlan | null {
  if (!(width > 0) || height / width <= MIN_ASPECT_TO_CUT) return null
  const count = Math.min(MAX_PARTS, Math.ceil(height / width / PART_ASPECT))
  const partHeight = height / count
  const slack = Math.floor(partHeight * CUT_SLACK)
  // A part can come out as tall as partHeight + 2 slack, when both its cuts move away.
  const scale = Math.min(1, MAX_SIDE / width, MAX_SIDE / (partHeight + 2 * slack))
  const cuts = Array.from({ length: count - 1 }, (_, i) => Math.round(partHeight * (i + 1)))
  return { scale, cuts, slack }
}

/**
 * How much is printed on each row of RGBA pixels `width` wide: the spread of
 * its brightness. A row between two lines of text is one flat colour (0 on a
 * screenshot, low on a photo), and a row through text is anything but.
 */
export function rowInk(data: Uint8ClampedArray, width: number): number[] {
  const rows = Math.floor(data.length / (width * 4))
  const ink: number[] = []
  for (let y = 0; y < rows; y++) {
    let sum = 0
    let sumSq = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      sum += luma
      sumSq += luma * luma
    }
    const mean = sum / width
    ink.push(Math.sqrt(Math.max(0, sumSq / width - mean * mean)))
  }
  return ink
}

// A cut keeps this many rows clear of text on either side, so that neither
// part gets a sliver of the line next to it.
const CUT_MARGIN = 4

/**
 * The row to cut at: the one with the least ink within CUT_MARGIN rows of it
 * (the middle of a gap between lines, not its edge), and of those the
 * nearest to `preferred`. Rows closer than that to either end aren't
 * candidates: what lies past the end is unknown.
 */
export function quietestRow(ink: number[], preferred: number): number {
  const margin = Math.min(CUT_MARGIN, Math.floor((ink.length - 1) / 2))
  const around = (y: number) => {
    let sum = 0
    for (let i = y - margin; i <= y + margin; i++) sum += ink[i]
    return sum
  }
  let best = margin
  let bestInk = around(margin)
  for (let y = margin + 1; y < ink.length - margin; y++) {
    const yInk = around(y)
    if (yInk < bestInk || (yInk === bestInk && Math.abs(y - preferred) < Math.abs(best - preferred))) {
      best = y
      bestInk = yInk
    }
  }
  return best
}

import { t } from '../i18n'
import { MAX_SIDE, planReceiptParts, quietestRow, rowInk } from './receiptParts'

export interface EncodedImage {
  base64: string
  mimeType: string
}

export interface ReceiptImages {
  /** The whole receipt in one picture. */
  whole: EncodedImage
  /** A long receipt cut top to bottom (see utils/receiptParts.ts), else empty. */
  parts: EncodedImage[]
}

// How wide the strip around a cut is drawn to look for the gap between two
// lines: enough to tell text from paper, and cheap to read back.
const CUT_SAMPLE_WIDTH = 300

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(t('receipts.canvasUnavailable'))
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

/** The rows `top`…`bottom` of the photo, scaled by `scale`, as a JPEG. */
function encodeRows(bitmap: ImageBitmap, top: number, bottom: number, scale: number): EncodedImage {
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round((bottom - top) * scale))
  const ctx = context(width, height)
  ctx.drawImage(bitmap, 0, top, bitmap.width, bottom - top, 0, 0, width, height)
  const dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.82)
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mimeType: 'image/jpeg' }
}

/** Where to cut near `cut`: the emptiest row within `slack` of it. */
function findCut(bitmap: ImageBitmap, cut: number, slack: number): number {
  const top = Math.max(1, cut - slack)
  const rows = Math.min(bitmap.height - 1, cut + slack) - top
  if (rows <= 0) return cut
  const width = Math.min(bitmap.width, CUT_SAMPLE_WIDTH)
  const ctx = context(width, rows)
  ctx.drawImage(bitmap, 0, top, bitmap.width, rows, 0, 0, width, rows)
  return top + quietestRow(rowInk(ctx.getImageData(0, 0, width, rows).data, width), cut - top)
}

/**
 * The receipt photo for POST /api/receipts/scan, compressed client-side: a
 * phone camera photo is easily 3000×4000px and several megabytes, while
 * Gemini needs a much lower resolution to read a receipt. A smaller payload
 * means both a faster request and staying under the backend's request-body
 * limit. A long receipt also comes cut into parts, which the backend reads
 * instead of `whole` (kept for servers from before parts).
 */
export async function receiptImages(file: File): Promise<ReceiptImages> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const whole = encodeRows(bitmap, 0, height, Math.min(1, MAX_SIDE / Math.max(width, height)))
    const plan = planReceiptParts(width, height)
    if (!plan) return { whole, parts: [] }
    const bounds = [0, ...plan.cuts.map((cut) => findCut(bitmap, cut, plan.slack)), height]
    const parts = bounds.slice(1).map((bottom, i) => encodeRows(bitmap, bounds[i], bottom, plan.scale))
    return { whole, parts }
  } finally {
    bitmap.close()
  }
}

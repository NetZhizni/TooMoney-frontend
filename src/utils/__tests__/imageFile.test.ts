import { afterEach, describe, expect, it, vi } from 'vitest'
import { pastedImage, readClipboardImage } from '../imageFile'

function clipboardWith(...items: Record<string, Blob>[]) {
  vi.stubGlobal('navigator', {
    clipboard: { read: async () => items.map((item) => ({ types: Object.keys(item), getType: async (type: string) => item[type] })) },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('readClipboardImage', () => {
  it('takes the image out of what was copied, whatever comes with it', async () => {
    const png = new Blob(['receipt'], { type: 'image/png' })
    clipboardWith({ 'text/plain': new Blob(['x']) }, { 'text/html': new Blob(['<img>']), 'image/png': png })
    const file = await readClipboardImage()
    expect(file?.type).toBe('image/png')
    expect(await file?.text()).toBe('receipt')
  })

  it('is null when there is no image', async () => {
    clipboardWith({ 'text/plain': new Blob(['x']) })
    expect(await readClipboardImage()).toBeNull()
    clipboardWith()
    expect(await readClipboardImage()).toBeNull()
  })

  it('rejects when the browser has no way to read the clipboard', async () => {
    vi.stubGlobal('navigator', {})
    await expect(readClipboardImage()).rejects.toThrow()
  })
})

describe('pastedImage', () => {
  const item = (type: string, file: File | null) => ({ type, getAsFile: () => file })
  const data = (...items: ReturnType<typeof item>[]) => ({ items }) as unknown as DataTransfer

  it('finds the image among the pasted items', () => {
    const file = new File(['receipt'], 'receipt.png', { type: 'image/png' })
    expect(pastedImage(data(item('text/html', null), item('image/png', file)))).toBe(file)
  })

  it('is null for text, or for nothing at all', () => {
    expect(pastedImage(data(item('text/plain', null)))).toBeNull()
    expect(pastedImage(null)).toBeNull()
  })
})

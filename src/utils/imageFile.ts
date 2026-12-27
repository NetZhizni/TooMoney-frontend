/** An image from the device or the clipboard, as a File (a receipt's photo, see PageFab.vue and ReceiptCaptureModal.vue). */

let picker: HTMLInputElement | null = null

/**
 * The system's own picker, for one image out of the gallery or the files.
 * Null when it's closed without one. Only right after a tap or a click: the
 * browser refuses to open it by itself.
 */
export function pickImageFile(): Promise<File | null> {
  // Left by a browser that doesn't say when the picker is closed with nothing.
  picker?.remove()
  const input = document.createElement('input')
  picker = input
  input.type = 'file'
  input.accept = 'image/*'
  input.hidden = true
  // Without it in the document, iOS may never report the choice.
  document.body.append(input)
  return new Promise((resolve) => {
    const done = () => {
      input.remove()
      resolve(input.files?.[0] ?? null)
    }
    input.addEventListener('change', done, { once: true })
    input.addEventListener('cancel', done, { once: true })
    input.click()
  })
}

/**
 * The clipboard's image, or null when it holds none. Rejects when the page
 * can't look: the browser has no way to read it (common on phones), or the
 * user said no. What's left then is the user pasting (`pastedImage`).
 */
export async function readClipboardImage(): Promise<File | null> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((itemType) => itemType.startsWith('image/'))
    if (type) return new File([await item.getType(type)], 'clipboard-image', { type })
  }
  return null
}

/** The image in a `paste` event, or null. */
export function pastedImage(data: DataTransfer | null): File | null {
  for (const item of data?.items ?? []) {
    const file = item.type.startsWith('image/') ? item.getAsFile() : null
    if (file) return file
  }
  return null
}

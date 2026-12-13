/** Triggers a browser file download for arbitrary text/binary content — a Blob + detached-anchor click, no server round-trip. */
export function downloadFile(content: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Not right away: Safari may still be starting the download when click()
  // returns, and revoking the URL under it cancels the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

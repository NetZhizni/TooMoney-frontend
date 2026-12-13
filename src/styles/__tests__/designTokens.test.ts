/**
 * Design-system guard (see DESIGN.md at the repo root).
 *
 * The app's look drifted because every component used to pick its own font
 * size, spacing and colors. These checks keep component <style> blocks on the
 * shared scales from styles/_tokens.scss, so a new screen can't quietly
 * introduce "13.5px" or "#fff" again. If a check fails, use the token or
 * global primitive DESIGN.md names — or, if the scale itself is missing a
 * step, add the step to _tokens.scss + DESIGN.md first.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../..', import.meta.url))

/** Spacing scale: 2px steps up to 16, then 20/24/28/32/40/48/56/64. */
const SPACING_PX = new Set([0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64])

/** Icon sizes: chip 24 · compact row 36 · list row 44 · grid tile 52 · detail header 64 · form preview 72 · picker preview 88. */
const ICON_PX = new Set([24, 36, 44, 52, 64, 72, 88])

/** Deliberate exceptions, each with its reason. Keyed `file|selector`. */
const ALLOW = new Map<string, string>([
  ['components/transactions/ReceiptCaptureModal.vue|.visually-hidden', 'standard screen-reader-only clip pattern (margin: -1px)'],
  ['components/transactions/ReceiptCaptureModal.vue|.camera-frame', 'letterbox behind the live camera feed is always black'],
])

interface Decl {
  file: string
  line: number
  selector: string
  prop: string
  value: string
}

function vueFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return vueFiles(p)
    return p.endsWith('.vue') ? [p] : []
  })
}

const files = vueFiles(SRC).map((path) => ({
  file: relative(SRC, path).split(sep).join('/'),
  text: readFileSync(path, 'utf8'),
}))

/** Every `prop: value` declaration inside the <style> blocks, with its innermost selector. */
const decls: Decl[] = files.flatMap(({ file, text }) => {
  const out: Decl[] = []
  const lines = text.split(/\r?\n/)
  let inStyle = false
  const selectors: string[] = []
  lines.forEach((raw, i) => {
    if (/^<style/.test(raw)) return void (inStyle = true)
    if (/^<\/style>/.test(raw)) return void (inStyle = false)
    if (!inStyle) return
    const line = raw.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').trim()
    if (!line || line.startsWith('*') || line.startsWith('/*')) return
    if (line.endsWith('{')) return void selectors.push(line.slice(0, -1).trim())
    if (line.startsWith('}')) return void selectors.pop()
    const m = line.match(/^([a-z-]+)\s*:\s*(.+?);?$/)
    if (m) out.push({ file, line: i + 1, selector: selectors[selectors.length - 1] ?? '', prop: m[1], value: m[2] })
  })
  return out
})

const allowed = (d: Decl) => ALLOW.has(`${d.file}|${d.selector}`)
const where = (d: Decl) => `${d.file}:${d.line} ${d.selector} { ${d.prop}: ${d.value} }`

describe('design tokens in component styles', () => {
  it('found the component styles to check', () => {
    expect(decls.length).toBeGreaterThan(1000)
  })

  it('font-size always comes from the type scale (--fs-*)', () => {
    const bad = decls.filter((d) => d.prop === 'font-size' && !/^(var\(--fs-[a-z0-9-]+\)|inherit)$/.test(d.value) && !allowed(d))
    expect(bad.map(where)).toEqual([])
  })

  it('padding, margin and gap stay on the spacing scale', () => {
    const spacing = /^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left|inline|block))?$/
    const bad = decls.filter((d) => {
      if (!spacing.test(d.prop) || allowed(d)) return false
      return [...d.value.matchAll(/(-?\d+(?:\.\d+)?)px/g)].some((m) => !SPACING_PX.has(Math.abs(Number(m[1]))))
    })
    expect(bad.map(where)).toEqual([])
  })

  it('border-radius uses the radius tokens (or 50% for circles)', () => {
    const bad = decls.filter(
      (d) => d.prop.endsWith('radius') && d.value.split(/\s+/).some((v) => !/^(var\(--radius-[a-z]+\)|50%|0)$/.test(v)) && !allowed(d),
    )
    expect(bad.map(where)).toEqual([])
  })

  it('no raw hex/rgb colors — use the color tokens', () => {
    const bad = decls.filter((d) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(d.value) && !allowed(d))
    expect(bad.map(where)).toEqual([])
  })

  // The parser above sees single-line declarations only: write a multi-property
  // `transition:` on one line, or it slips past this check.
  it('transition and animation timings come from the motion tokens (--dur-*, --ease-*)', () => {
    const timed = /^(transition|transition-duration|animation|animation-duration)$/
    const rawTime = /(^|[\s,(])\d*\.?\d+m?s\b/
    const bad = decls.filter((d) => timed.test(d.prop) && rawTime.test(d.value) && !allowed(d))
    expect(bad.map(where)).toEqual([])
  })

  it('transitions name their properties and take their timing from the tokens', () => {
    const bad: string[] = []
    for (const { file, text } of files) {
      text.split(/\r?\n/).forEach((line, i) => {
        const include = line.match(/@include transition\((.*)\)/)
        if (include && (!include[1].trim() || /(^|[\s,(])\d*\.?\d+m?s\b/.test(include[1]))) bad.push(`${file}:${i + 1} ${line.trim()}`)
        if (/transition(-property)?\s*:\s*all\b/.test(line)) bad.push(`${file}:${i + 1} ${line.trim()}`)
      })
    }
    expect(bad).toEqual([])
  })
})

describe('icon sizes in templates', () => {
  it('IconCircle / category budget icons use the icon size scale', () => {
    const bad: string[] = []
    for (const { file, text } of files) {
      for (const m of text.matchAll(/<(IconCircle|CategoryBudgetIcon|BudgetFillIcon)\b[^>]*?:size="(\d+)"/g)) {
        if (!ICON_PX.has(Number(m[2]))) bad.push(`${file}: <${m[1]} :size="${m[2]}">`)
      }
    }
    expect(bad).toEqual([])
  })
})

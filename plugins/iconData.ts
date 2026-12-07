import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { SimpleIcon } from 'simple-icons'
import type { Plugin } from 'vite'

// Icon data the app imports lazily, generated at bundle time from the pinned
// icon packages rather than imported as published:
// - `virtual:simple-icons`: [slug, title, path] for every Simple Icons logo,
//   without the package entry's source and guideline URLs, brand colours and
//   per-icon objects (4.7MB instead of 5.1MB).
// - `virtual:icon-search-meta`: the words the icon picker searches besides
//   icon names: MDI's aliases and tags (from @mdi/svg's meta.json, the same
//   release as @mdi/js) and Simple Icons' alternative names.
// Both are emitted as JSON.parse() of a string literal, which a browser parses
// much faster than an object literal of the same size.

const SIMPLE_ICONS_ID = 'virtual:simple-icons'
const SEARCH_META_ID = 'virtual:icon-search-meta'

const require = createRequire(import.meta.url)

interface MdiMetaEntry {
  name: string
  aliases?: string[]
  tags?: string[]
}

interface SimpleIconsDataEntry {
  title: string
  slug: string
  aliases?: {
    aka?: string[]
    dup?: { title: string }[]
    loc?: Record<string, string>
  }
}

function jsonModule(data: unknown): string {
  return `export default JSON.parse(${JSON.stringify(JSON.stringify(data))})\n`
}

function readJson<T>(specifier: string): T {
  return JSON.parse(readFileSync(require.resolve(specifier), 'utf8')) as T
}

/** "silverware-fork-knife" -> "mdiSilverwareForkKnife", the @mdi/js export name. */
export function mdiExportName(name: string): string {
  return `mdi${name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`
}

async function simpleIconRows(): Promise<[string, string, string][]> {
  // Typed through Node's CommonJS interop, the namespace may also hold a
  // `default` (the module itself): keep only the icon objects.
  const icons = Object.values(await import('simple-icons')).filter(
    (value): value is SimpleIcon => typeof value === 'object' && value !== null && 'slug' in value && 'path' in value,
  )
  return icons
    .map((icon): [string, string, string] => [icon.slug, icon.title, icon.path])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

function searchMeta() {
  const tags: string[] = []
  const tagIndex = new Map<string, number>()
  const mdi: [string, string[], number[]][] = []
  for (const entry of readJson<MdiMetaEntry[]>('@mdi/svg/meta.json')) {
    const aliases = (entry.aliases ?? []).map((alias) => alias.replaceAll('-', ' '))
    const tagIds = (entry.tags ?? []).map((tag) => {
      let id = tagIndex.get(tag)
      if (id === undefined) {
        id = tags.push(tag) - 1
        tagIndex.set(tag, id)
      }
      return id
    })
    if (aliases.length || tagIds.length) mdi.push([mdiExportName(entry.name), aliases, tagIds])
  }

  const si: [string, string[]][] = []
  for (const entry of readJson<SimpleIconsDataEntry[]>('simple-icons/icons.json')) {
    const { aka = [], dup = [], loc = {} } = entry.aliases ?? {}
    const names = [...aka, ...dup.map((d) => d.title), ...Object.values(loc)]
    if (names.length) si.push([entry.slug, names])
  }

  return { tags, mdi, si }
}

export function iconData(): Plugin {
  return {
    name: 'toomoney-icon-data',
    resolveId(id) {
      return id === SIMPLE_ICONS_ID || id === SEARCH_META_ID ? `\0${id}` : null
    },
    async load(id) {
      // No source map: generated data has no source to map to, and the dev
      // server would otherwise inline one, which made the logos ~30MB there.
      if (id === `\0${SIMPLE_ICONS_ID}`) return { code: jsonModule(await simpleIconRows()), map: { mappings: '' } }
      if (id === `\0${SEARCH_META_ID}`) return { code: jsonModule(searchMeta()), map: { mappings: '' } }
      return null
    },
  }
}

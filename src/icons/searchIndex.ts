// The icon picker's search, loaded only when the picker opens: this module,
// the generated MDI aliases and tags, and the concept words in all 21
// languages make one lazy chunk. It imports nothing the app's entry chunk
// has (the picker passes in the icon lists), so that chunk's content hash,
// and the copy a device caches, only change when the search data does.
import meta from 'virtual:icon-search-meta'
import { ICON_CONCEPTS } from './concepts'
import { ICON_KEYWORDS } from './keywords'
import { buildIconSearchIndex, mdiNameWords, searchIconIndex, type IconSearchSource } from '../utils/iconSearch'

export type IconSearch = (query: string, limit: number) => string[]

// The same prefix utils/icons.ts gives a stored Simple Icons logo id.
const SIMPLE_ICON_PREFIX = 'si:'

let built: { mdiNames: readonly string[]; simpleIcons: ReadonlyMap<string, { title: string }> | null; search: IconSearch } | null = null

/**
 * Search over the given MDI names and Simple Icons logos (null if that set
 * failed to load). Built once and reused while the inputs stay the same.
 */
export function createIconSearch(mdiNames: readonly string[], simpleIcons: ReadonlyMap<string, { title: string }> | null): IconSearch {
  if (built && built.mdiNames === mdiNames && built.simpleIcons === simpleIcons) return built.search

  const mdiAliases = new Map(meta.mdi.map(([name, aliases]) => [name, aliases]))
  const logoNames = new Map(meta.si)
  const tags: IconSearchSource['tags'] = {}
  for (const [name, , tagIds] of meta.mdi) {
    for (const tagId of tagIds) (tags[meta.tags[tagId]] ??= []).push(name)
  }

  const index = buildIconSearchIndex({
    icons: [
      ...mdiNames.map((name) => ({ id: name, names: [mdiNameWords(name), ...(mdiAliases.get(name) ?? [])] })),
      ...[...(simpleIcons ?? [])].map(([slug, { title }]) => ({
        id: `${SIMPLE_ICON_PREFIX}${slug}`,
        names: [title, ...(logoNames.get(slug) ?? [])],
      })),
    ],
    tags,
    concepts: ICON_CONCEPTS,
    keywords: Object.values(ICON_KEYWORDS),
  })
  const search: IconSearch = (query, limit) => searchIconIndex(index, query, limit)
  built = { mdiNames, simpleIcons, search }
  return search
}

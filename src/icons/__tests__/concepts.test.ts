import * as mdi from '@mdi/js'
import meta from 'virtual:icon-search-meta'
import simpleIconRows from 'virtual:simple-icons'
import { describe, expect, it } from 'vitest'
import { ICON_CONCEPTS } from '../concepts'
import { ICON_KEYWORDS } from '../keywords'
import { createIconSearch } from '../searchIndex'
import { ICON_NAMES, POPULAR_ICONS, POPULAR_LOGOS, loadSimpleIcons } from '../../utils/icons'

const mdiNames = new Set(Object.keys(mdi))
const logoSlugs = new Set(simpleIconRows.map(([slug]) => slug))
const mdiTags = new Set(meta.tags)

function exists(id: string): boolean {
  if (id.startsWith('#')) return mdiTags.has(id.slice(1))
  if (id.startsWith('si:')) return logoSlugs.has(id.slice(3))
  return mdiNames.has(id)
}

describe('icon data', () => {
  it('lists only icons, logos and tags that exist in the pinned packages', () => {
    const missing = Object.values(ICON_CONCEPTS).flat().filter((id) => !exists(id))
    expect(missing).toEqual([])
    expect([...POPULAR_ICONS, ...POPULAR_LOGOS].filter((id) => !exists(id))).toEqual([])
  })

  it('names every MDI icon in the search metadata as @mdi/js exports it', () => {
    expect(meta.mdi.map(([name]) => name).filter((name) => !mdiNames.has(name))).toEqual([])
  })

  it('gives every concept at least one word in every language', () => {
    const empty = Object.entries(ICON_KEYWORDS).flatMap(([locale, words]) =>
      Object.entries(words)
        .filter(([, list]) => !list.split(',').some((word) => word.trim()))
        .map(([concept]) => `${locale}.${concept}`),
    )
    expect(empty).toEqual([])
  })
})

describe('icon search over the real data', async () => {
  const search = createIconSearch(ICON_NAMES, await loadSimpleIcons())

  it('finds the same icon in every language', () => {
    for (const query of ['кава', 'coffee', 'кофе', 'Kaffee', 'café', 'kawa', '咖啡', 'コーヒー', '커피', 'कॉफ़ी', 'قهوة']) {
      expect(search(query, 5)[0], query).toBe('mdiCoffeeOutline')
    }
    for (const query of ['таксі', 'taxi', 'такси', 'taksówka', 'タクシー', '택시', 'टैक्सी', 'تاكسي']) {
      expect(search(query, 5)[0], query).toBe('mdiTaxi')
    }
  })

  it('treats the apostrophe forms alike', () => {
    expect(search("м'ясо", 10)).toEqual(search('мʼясо', 10))
    expect(search('мясо', 10)).toEqual(search('мʼясо', 10))
    expect(search('мʼясо', 1)).toEqual(['mdiFoodSteak'])
  })

  it('finds logos by name, also typed in Cyrillic', () => {
    expect(search('netflix', 2)).toContain('si:netflix')
    expect(search('нетфлікс', 2)).toContain('si:netflix')
    expect(search('спотіфай', 2)).toContain('si:spotify')
    expect(search('антропік', 1)).toEqual(['si:anthropic'])
  })

  it("finds a brand's products too, before mere sound-alikes", () => {
    expect(search('клод', 2)).toEqual(['si:claude', 'si:claudecode'])
    const google = search('гугл', 150)
    expect(google.slice(0, 2)).toEqual(['mdiGoogle', 'si:google'])
    expect(google).toEqual(expect.arrayContaining(['si:googlepay', 'si:googlemaps', 'si:googledrive']))
  })
})

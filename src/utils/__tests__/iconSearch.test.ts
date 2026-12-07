import { describe, expect, it } from 'vitest'
import { buildIconSearchIndex, consonantSkeleton, normalizeSearchText, searchIconIndex, spokenForm, transliterate } from '../iconSearch'

describe('normalizeSearchText', () => {
  it('lowercases and drops accents on Latin and Cyrillic letters', () => {
    expect(normalizeSearchText('Café Über')).toBe('cafe uber')
    expect(normalizeSearchText('Їжа й Ёлка')).toBe('іжа и елка')
  })

  it('drops apostrophes and turns other punctuation into spaces', () => {
    expect(normalizeSearchText("м'ясо")).toBe('мясо')
    expect(normalizeSearchText('мʼясо')).toBe('мясо')
    expect(normalizeSearchText('  hot-dog, fries! ')).toBe('hot dog fries')
  })

  it('keeps the marks other scripts need', () => {
    expect(normalizeSearchText('खाना')).toBe('खाना')
    expect(normalizeSearchText('ガソリン')).toBe('ガソリン')
  })
})

describe('transliteration and consonant skeletons', () => {
  it('spells Ukrainian and Russian in Latin letters', () => {
    expect(transliterate('гугл')).toBe('gugl')
    expect(transliterate('нетфлікс')).toBe('netfliks')
    expect(transliterate('щастя')).toBe('shchastya')
  })

  it('agree between a transliteration and the original spelling', () => {
    expect(consonantSkeleton(transliterate('нетфлікс'))).toBe(consonantSkeleton('netflix'))
    expect(consonantSkeleton(transliterate('гугл'))).toBe(consonantSkeleton('google'))
    expect(consonantSkeleton(transliterate('макдональдс'))).toBe(consonantSkeleton('mcdonalds'))
    expect(consonantSkeleton(transliterate('антропік'))).toBe(consonantSkeleton('anthropic'))
  })

  it('spell an English word roughly as it is said', () => {
    expect(spokenForm('claude')).toBe('klod')
    expect(spokenForm('cloud')).toBe('klaud')
    expect(spokenForm('google')).toBe('gugl')
  })
})

describe('searchIconIndex', () => {
  const index = buildIconSearchIndex({
    icons: [
      { id: 'mdiCoffee', names: ['Coffee', 'cafe'] },
      { id: 'mdiCoffeeOutline', names: ['Coffee Outline'] },
      { id: 'mdiTea', names: ['Tea'] },
      { id: 'mdiFood', names: ['Food'] },
      { id: 'mdiCarrot', names: ['Carrot'] },
      { id: 'mdiCloud', names: ['Cloud'] },
      { id: 'mdiCloudUpload', names: ['Cloud Upload'] },
      { id: 'si:anthropic', names: ['Anthropic'] },
      { id: 'si:claude', names: ['Claude'] },
      { id: 'si:claudecode', names: ['Claude Code'] },
      { id: 'si:eagle', names: ['Eagle'] },
      { id: 'si:google', names: ['Google'] },
      { id: 'si:googlepay', names: ['Google Pay'] },
      { id: 'si:netflix', names: ['Netflix'] },
    ],
    tags: { 'Food / Drink': ['mdiFood', 'mdiCarrot', 'mdiCoffee'] },
    concepts: { cafe: ['mdiCoffeeOutline', 'mdiCoffee', 'mdiTea', 'si:starbucks', '#Food / Drink'] },
    keywords: [{ cafe: 'coffee, cafe' }, { cafe: 'кава, кавʼярня' }, { cafe: 'Kaffee' }],
  })

  it("finds a concept's icons by its words in any language: listed ones first, then its tag's", () => {
    // si:starbucks isn't in this index (as when the logos fail to load), so it is skipped.
    const coffee = ['mdiCoffeeOutline', 'mdiCoffee', 'mdiTea', 'mdiFood', 'mdiCarrot']
    expect(searchIconIndex(index, 'кава', 10)).toEqual(coffee)
    expect(searchIconIndex(index, 'KAFFEE', 10)).toEqual(coffee)
    expect(searchIconIndex(index, 'кавʼяр', 10)).toEqual(coffee)
  })

  it('finds an icon by its own name', () => {
    expect(searchIconIndex(index, 'netflix', 10)).toEqual(['si:netflix'])
    expect(searchIconIndex(index, 'carr', 10)).toEqual(['mdiCarrot'])
  })

  it('finds a brand typed in Cyrillic', () => {
    expect(searchIconIndex(index, 'нетфлікс', 10)).toEqual(['si:netflix'])
    expect(searchIconIndex(index, 'антропік', 10)).toEqual(['si:anthropic'])
  })

  it('finds products named after the brand, and ranks sound-alikes by how they are said', () => {
    // Eagle sounds alike ("gl") but starts differently.
    expect(searchIconIndex(index, 'гугл', 10)).toEqual(['si:google', 'si:googlepay', 'si:eagle'])
    // Claude and cloud share their consonants; "клод" is said like Claude, "клауд" like cloud.
    expect(searchIconIndex(index, 'клод', 10)).toEqual(['si:claude', 'si:claudecode', 'mdiCloud', 'mdiCloudUpload'])
    expect(searchIconIndex(index, 'клауд', 10)).toEqual(['mdiCloud', 'mdiCloudUpload', 'si:claude', 'si:claudecode'])
  })

  it('returns nothing for an empty query and at most `limit` icons', () => {
    expect(searchIconIndex(index, '  ', 10)).toEqual([])
    expect(searchIconIndex(index, 'e', 2)).toHaveLength(2)
  })
})

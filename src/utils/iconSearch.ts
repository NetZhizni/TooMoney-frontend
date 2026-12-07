// Icon search for the picker: one ranked list over MDI icons and Simple Icons
// logos. An icon matches by its name (English), by MDI's aliases, by the
// words of any concept it belongs to (src/icons/concepts.ts, in every app
// language), and, for a Cyrillic query, by a transliteration of it, so
// "нетфлікс" finds Netflix. Pure, with no Vue or app imports: it is bundled
// only into the picker's lazy search chunk.

export interface IconSearchSource {
  /** Every icon, in the order ties fall back to. `names[0]` is its own name, the rest are aliases. */
  icons: { id: string; names: string[] }[]
  /** MDI icons per tag, for a concept's `#<tag>` entries. */
  tags: Record<string, string[]>
  /** Icons per concept, best first; `#<tag>` expands to every icon with that tag. */
  concepts: Record<string, readonly string[]>
  /** Each language's words per concept, comma-separated. */
  keywords: Record<string, string>[]
}

/** How a Latin term sounds, for matching a transliterated query. */
interface Sound {
  /** The whole term's consonant skeleton (see consonantSkeleton). */
  skeleton: string
  /** The whole term as it is said (see spokenForm). */
  spoken: string
  /** Its first word's skeleton and spoken form, when it has several: a product's name usually leads with the brand ("Claude Code", "Google Pay"). */
  firstWord: { skeleton: string; spoken: string } | null
  /** How it starts (see soundStart). */
  start: string
}

interface Term {
  text: string
  /** Set for Latin-only terms, the ones a transliterated query can sound like. */
  sound: Sound | null
}

interface IndexedIcon {
  id: string
  terms: Term[]
}

interface IndexedKeyword {
  text: string
  /** The concept's icons, best first. */
  ids: string[]
  /** Where the icons from the concept's `#<tag>` entries start: those rank lower. */
  broadFrom: number
}

export interface IconSearchIndex {
  icons: IndexedIcon[]
  keywords: IndexedKeyword[]
  order: Map<string, number>
}

/**
 * Lower case, no punctuation, and no accents on Latin or Cyrillic letters
 * (é → e, ї → і, й → и), so a query matches with or without them. Other
 * scripts keep their marks, where they carry meaning (Devanagari vowel signs,
 * Japanese dakuten). Apostrophes go (мʼясо = мясо), other punctuation becomes a space.
 */
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Cyrillic}])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/['’ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h',
  ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ъ: '', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ё: 'yo',
}

/** Ukrainian or Russian text in Latin letters, the way a brand name is spelled: "гугл" → "gugl". */
export function transliterate(text: string): string {
  return text.replace(/[Ѐ-ӿ]/g, (ch) => CYRILLIC_TO_LATIN[ch] ?? ch)
}

/** Latin letters that a transliteration spells alike, merged: "ph" and f, "th" and t, c, q and k, x and ks, w and v, z and s. */
function mergeSounds(latin: string): string {
  return latin
    .replace(/\s+/g, '')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/ck/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/[qc]/g, 'k')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
}

/**
 * The consonants of a Latin word, with letters that sound alike merged and
 * repeats collapsed: a transliterated spelling and the original then agree
 * ("netfliks" and "netflix" are both "ntflks", "gugl" and "google" both "gl").
 */
export function consonantSkeleton(latin: string): string {
  return mergeSounds(latin)
    .replace(/[aeiouy]/g, '')
    .replace(/(.)\1+/g, '$1')
}

/**
 * How a word starts: its first letter with sounds merged, and any vowel as
 * "V", since a transliteration often swaps those ("епл" for apple).
 */
export function soundStart(latin: string): string {
  const first = mergeSounds(latin).charAt(0)
  return /[aeiouy]/.test(first) ? 'V' : first
}

/**
 * An English term spelled roughly as it is said, the way a Ukrainian or
 * Russian spelling of it reads once transliterated: "claude" → "klod"
 * (клод), "cloud" → "klaud" (клауд), "google" → "gugl" (гугл). Ranks
 * sound-alikes, whose consonants alone can't tell Claude from cloud.
 */
export function spokenForm(latin: string): string {
  return mergeSounds(
    latin
      .replace(/\s+/g, '')
      .replace(/au|aw/g, 'o')
      .replace(/ou|ow/g, 'au')
      .replace(/ee|ea/g, 'i')
      .replace(/oo/g, 'u')
      .replace(/y$/, 'i')
      .replace(/([^aeiou])e$/, '$1'),
  ).replace(/(.)\1+/g, '$1')
}

/** Edits (insert, delete, replace a letter) to turn one string into the other. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

/** "mdiSilverwareForkKnife" → "Silverware Fork Knife". */
export function mdiNameWords(name: string): string {
  return name
    .replace(/^mdi/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
}

const LATIN_TERM = /^[a-z0-9 ]+$/

function indexTerm(name: string): Term | null {
  const text = normalizeSearchText(name)
  if (!text) return null
  if (!LATIN_TERM.test(text)) return { text, sound: null }
  const words = text.split(' ')
  return {
    text,
    sound: {
      skeleton: consonantSkeleton(text),
      spoken: spokenForm(text),
      firstWord: words.length > 1 ? { skeleton: consonantSkeleton(words[0]), spoken: spokenForm(words[0]) } : null,
      start: soundStart(text),
    },
  }
}

export function buildIconSearchIndex(source: IconSearchSource): IconSearchIndex {
  const order = new Map<string, number>()
  const icons: IndexedIcon[] = []
  for (const icon of source.icons) {
    if (order.has(icon.id)) continue
    order.set(icon.id, icons.length)
    icons.push({ id: icon.id, terms: icon.names.map(indexTerm).filter((term): term is Term => term !== null) })
  }

  // A concept's icons, best first, keeping only icons this index has (no
  // logos if the Simple Icons set failed to load), each once.
  const conceptIcons = new Map<string, { ids: string[]; broadFrom: number }>()
  for (const [concept, entries] of Object.entries(source.concepts)) {
    const listed = entries.filter((entry) => !entry.startsWith('#'))
    const tagged = entries.filter((entry) => entry.startsWith('#')).flatMap((entry) => source.tags[entry.slice(1)] ?? [])
    const ids = [...new Set([...listed, ...tagged])].filter((id) => order.has(id))
    conceptIcons.set(concept, { ids, broadFrom: ids.filter((id) => listed.includes(id)).length })
  }

  const keywords: IndexedKeyword[] = []
  const seen = new Set<string>()
  for (const language of source.keywords) {
    for (const [concept, words] of Object.entries(language)) {
      const members = conceptIcons.get(concept)
      if (!members) continue
      for (const word of words.split(',')) {
        const text = normalizeSearchText(word)
        const key = `${concept}\n${text}`
        if (!text || seen.has(key)) continue
        seen.add(key)
        keywords.push({ text, ...members })
      }
    }
  }

  return { icons, keywords, order }
}

/** 4: the whole term, 3: its start, 2: the start of a later word, 1: anywhere in it, 0: no match. */
function matchStrength(term: string, query: string): number {
  if (term === query) return 4
  if (term.startsWith(query)) return 3
  if (term.includes(` ${query}`)) return 2
  if (term.includes(query)) return 1
  return 0
}

// Scores by match strength (index 1-4). A concept's words beat icon names
// (they are curated for what people look for), names beat aliases, and a
// transliterated or sound-alike match comes after a direct one.
const KEYWORD_SCORE = [0, 40, 70, 90, 100]
const NAME_SCORE = [0, 45, 75, 85, 95]
const ALIAS_PENALTY = 5
const BROAD_PENALTY = 15
const TRANSLITERATED_PENALTY = 10
const SKELETON_SCORE = 50
const FIRST_WORD_SKELETON_SCORE = 47
const SKELETON_PREFIX_SCORE = 35
const SAME_START_BONUS = 3
const OTHER_START_PENALTY = 10
/** Per letter the spoken forms differ by, up to MAX_EDITS: "клод" is Claude before cloud. */
const EDIT_PENALTY = 4
const MAX_EDITS = 5

/** Icon ids matching the query, best first. */
export function searchIconIndex(index: IconSearchIndex, query: string, limit: number): string[] {
  const q = normalizeSearchText(query)
  if (!q) return []

  const scores = new Map<string, number>()
  const score = (id: string, value: number) => {
    if (value > (scores.get(id) ?? 0)) scores.set(id, value)
  }

  for (const keyword of index.keywords) {
    const strength = matchStrength(keyword.text, q)
    if (!strength) continue
    keyword.ids.forEach((id, position) => {
      // Later icons in a concept rank a little lower, keeping its order.
      score(id, KEYWORD_SCORE[strength] - (position >= keyword.broadFrom ? BROAD_PENALTY : 0) - Math.min(position, 50) * 0.1)
    })
  }

  const cyrillic = /\p{Script=Cyrillic}/u.test(q)
  const latin = cyrillic ? transliterate(q) : ''
  const skeleton = cyrillic && q.length >= 3 ? consonantSkeleton(latin) : ''
  const start = skeleton ? soundStart(latin) : ''
  const spoken = skeleton ? mergeSounds(latin).replace(/(.)\1+/g, '$1') : ''
  const unlike = (termSpoken: string) => EDIT_PENALTY * Math.min(editDistance(spoken, termSpoken), MAX_EDITS)
  for (const icon of index.icons) {
    icon.terms.forEach((term, i) => {
      const penalty = i > 0 ? ALIAS_PENALTY : 0
      const strength = matchStrength(term.text, q)
      if (strength) score(icon.id, NAME_SCORE[strength] - penalty)
      if (!cyrillic || term.sound === null) return
      const transliterated = matchStrength(term.text, latin)
      if (transliterated) score(icon.id, NAME_SCORE[transliterated] - penalty - TRANSLITERATED_PENALTY)
      if (skeleton.length < 2) return
      const { sound } = term
      // A sound-alike that starts differently is weak evidence: "гугл" sounds like Eagle too.
      const startScore = sound.start === start ? SAME_START_BONUS : -OTHER_START_PENALTY
      if (sound.skeleton === skeleton) score(icon.id, SKELETON_SCORE + startScore - unlike(sound.spoken) - penalty)
      else if (skeleton.length >= 4 && sound.skeleton.startsWith(skeleton)) score(icon.id, SKELETON_PREFIX_SCORE + startScore - penalty)
      // The brand alone: "клод" finds Claude Code, "гугл" every Google product.
      const { firstWord } = sound
      if (firstWord?.skeleton === skeleton && sound.start === start) {
        score(icon.id, FIRST_WORD_SKELETON_SCORE - unlike(firstWord.spoken) - penalty)
      }
    })
  }

  return [...scores]
    .sort((a, b) => b[1] - a[1] || (index.order.get(a[0]) ?? 0) - (index.order.get(b[0]) ?? 0))
    .slice(0, limit)
    .map(([id]) => id)
}

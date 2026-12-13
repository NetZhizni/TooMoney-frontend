import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DUR_BASE_MS, DUR_EMPHASIS_MS, DUR_FAST_MS, DUR_SLOW_MS, motionMs, prefersReducedMotion } from '../motion'

const tokens = readFileSync(fileURLToPath(new URL('../../styles/_tokens.scss', import.meta.url)), 'utf8')

function tokenMs(name: string): number {
  const m = tokens.match(new RegExp(`--${name}:\\s*([\\d.]+)s;`))
  return m ? Math.round(Number(m[1]) * 1000) : NaN
}

describe('motion constants', () => {
  it('match the --dur-* tokens', () => {
    expect(tokenMs('dur-fast')).toBe(DUR_FAST_MS)
    expect(tokenMs('dur-base')).toBe(DUR_BASE_MS)
    expect(tokenMs('dur-slow')).toBe(DUR_SLOW_MS)
    expect(tokenMs('dur-emphasis')).toBe(DUR_EMPHASIS_MS)
  })

  it('keep their duration where nothing asks for less motion (no matchMedia here)', () => {
    expect(prefersReducedMotion()).toBe(false)
    expect(motionMs(400)).toBe(400)
  })
})

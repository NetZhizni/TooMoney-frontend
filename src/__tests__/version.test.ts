/**
 * A push to main tags the commit `v<version>` from package.json and publishes
 * a GitHub release with that version's section of CHANGELOG.md
 * (.github/workflows/release.yml). Bump it with
 * `npm version patch|minor --no-git-tag-version`, which keeps package-lock.json
 * in step and neither commits nor tags, and add the section with it.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

interface PackageFile {
  version?: unknown
  packages?: Record<string, { version?: unknown }>
}

const readJson = (name: string) => JSON.parse(readFileSync(ROOT + name, 'utf8')) as PackageFile

describe('package version', () => {
  const pkg = readJson('package.json')
  const lock = readJson('package-lock.json')

  it('is a plain X.Y.Z version, which the release workflow requires', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('is the same in package-lock.json', () => {
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages?.['']?.version).toBe(pkg.version)
  })

  it('has its section in CHANGELOG.md, which becomes the release notes', () => {
    const headings = readFileSync(ROOT + 'CHANGELOG.md', 'utf8').split(/\r?\n/).filter((line) => line.startsWith('## ['))
    const version = String(pkg.version).replaceAll('.', '\\.')
    expect(headings).toContainEqual(expect.stringMatching(new RegExp(`^## \\[${version}\\] - \\d{4}-\\d{2}-\\d{2}$`)))
  })
})

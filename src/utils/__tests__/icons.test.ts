import { mdiHelpCircleOutline, mdiWallet } from '@mdi/js'
import { describe, expect, it } from 'vitest'
import { getIconPath, hasSimpleIcons, iconLabel, loadSimpleIcons } from '../icons'

describe('getIconPath', () => {
  it('draws an MDI icon by name, and a "?" for an unknown one', () => {
    expect(getIconPath('mdiWallet')).toBe(mdiWallet)
    expect(getIconPath('mdiNoSuchIcon')).toBe(mdiHelpCircleOutline)
    expect(getIconPath(undefined)).toBe(mdiHelpCircleOutline)
  })

  it('draws a logo once its set has loaded, and nothing before', async () => {
    expect(hasSimpleIcons()).toBe(false)
    expect(getIconPath('si:netflix')).toBe('')
    await loadSimpleIcons()
    expect(hasSimpleIcons()).toBe(true)
    expect(getIconPath('si:netflix')).toMatch(/^[Mm][\d.-]/)
    expect(iconLabel('si:netflix')).toBe('Netflix')
  })

  it('draws nothing for a logo the pinned Simple Icons release lacks', async () => {
    await loadSimpleIcons()
    expect(getIconPath('si:no-such-brand')).toBe('')
    expect(iconLabel('si:no-such-brand')).toBe('no-such-brand')
  })
})

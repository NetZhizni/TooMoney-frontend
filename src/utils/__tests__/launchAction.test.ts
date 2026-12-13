import { describe, expect, it } from 'vitest'
import { parseLaunchAction } from '../launchAction'

describe('parseLaunchAction', () => {
  it('knows the three shortcuts', () => {
    expect(parseLaunchAction('expense')).toBe('expense')
    expect(parseLaunchAction('income')).toBe('income')
    expect(parseLaunchAction('scan')).toBe('scan')
  })

  it('anything else is no action', () => {
    expect(parseLaunchAction(undefined)).toBeNull()
    expect(parseLaunchAction(null)).toBeNull()
    expect(parseLaunchAction('')).toBeNull()
    expect(parseLaunchAction('transfer')).toBeNull()
    expect(parseLaunchAction('EXPENSE')).toBeNull()
    // a repeated query key comes as an array
    expect(parseLaunchAction(['expense', 'income'])).toBeNull()
  })
})

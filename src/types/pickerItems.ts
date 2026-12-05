import type { CurrencyDisplayStyle } from '../utils/format'
import type { AccountType } from './models'

/**
 * Display-ready row for AccountPickerModal — accounts (own or a family
 * member's) already flattened out of their stores, so the picker itself
 * stays a dumb, reusable list renderer. The picker groups rows by `type`,
 * the same split as the Accounts page tabs, and lists another member's
 * accounts (`ownerId`) after the viewer's own, under that member's name.
 */
export interface AccountPickerItem {
  id: string
  name: string
  icon: string
  color: string
  currency: string
  // The source account's own Settings → "Формат валюти" override, if any
  // (see Account.currencyDisplay) — carried through so AccountPickerModal.vue
  // can format `balance` the same way the account's own card does.
  currencyDisplay?: CurrencyDisplayStyle | null
  balance?: number
  type: AccountType
  // Set only for another family member's account (a transfer's destination).
  ownerId?: string
}

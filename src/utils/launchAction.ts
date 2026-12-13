/** What a manifest shortcut asks the app to open (`/operations?action=…`, see vite.config.ts). */
export type LaunchAction = 'expense' | 'income' | 'scan'

/** The action a `?action=` query value names, or null for none or one this app doesn't know. */
export function parseLaunchAction(value: unknown): LaunchAction | null {
  return value === 'expense' || value === 'income' || value === 'scan' ? value : null
}

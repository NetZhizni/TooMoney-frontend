import { beforeEach, describe, expect, test, vi, type Mock } from 'vitest'

vi.mock('firebase/auth', () => ({ onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signOut: vi.fn() }))
vi.mock('../../firebase', () => ({ getFirebaseAuth: () => ({}), googleProvider: {} }))
vi.mock('../../api/http', () => ({ default: { get: vi.fn() } }))
vi.mock('../../db/sync', () => ({ startAutoSync: vi.fn() }))
vi.mock('../../i18n', () => ({ t: (key: string) => key, locale: { value: 'en' }, preloadLocale: vi.fn() }))
vi.mock('../../i18n/locale', () => ({ seedLocaleSettingFromBackend: () => false }))
vi.mock('../../utils/format', () => ({ seedFormatSettingsFromBackend: vi.fn() }))

import { createPinia, setActivePinia } from 'pinia'
import { watch } from 'vue'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import http from '../../api/http'
import { startAutoSync } from '../../db/sync'
import { db } from '../../db/schema'
import { useAuthStore } from '../auth'
import type { Profile } from '../../types/models'

const api = http as unknown as { get: Mock }
const CACHE_KEY = 'toomoney:profile'

const profileOf = (uid: string, email: string): Profile => ({
  uid,
  email,
  displayName: uid,
  photoURL: null,
  color: '#000000',
  role: 'member',
  isActive: true,
  createdAt: 0,
})

/** GET /api/auth/me's answer for `p`. */
const me = (p: Profile) => ({
  data: {
    user: { id: p.uid, email: p.email, displayName: p.displayName, photoUrl: null, color: p.color, role: p.role, isActive: true, createdAt: 0 },
  },
})

const firebaseUser = (email: string) => ({ email }) as never

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  }
}

/** What onAuthStateChanged was handed — Firebase calls it once the stored session is restored, and on every change after. */
let authChanged: (user: unknown) => Promise<void>

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
  await Promise.all(db.tables.map((table) => table.clear()))
  ;(onAuthStateChanged as Mock).mockImplementation((_auth, callback) => {
    authChanged = callback
    return vi.fn()
  })
  ;(startAutoSync as Mock).mockReturnValue(vi.fn())
})

/** A device `p` already used: their profile cached, their settings in Dexie. */
async function usedBefore(p: Profile) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(p))
  await db.settings.put({ id: p.uid, baseCurrency: 'UAH', theme: 'system', onboarded: true })
}

describe('startRemoteAuth', () => {
  const alice = profileOf('u-alice', 'alice@example.com')
  const bob = profileOf('u-bob', 'bob@example.com')

  test('a device the profile already uses is ready at once, before Firebase or the backend answers', async () => {
    await usedBefore(alice)
    const auth = useAuthStore()
    const readyValues: boolean[] = []
    watch(() => auth.ready, (ready) => readyValues.push(ready), { flush: 'sync' })

    await auth.startRemoteAuth()

    expect(auth.ready).toBe(true)
    expect(auth.profile?.uid).toBe('u-alice')
    expect(api.get).not.toHaveBeenCalled()

    // Firebase restores the same session, /api/auth/me agrees: nothing on screen flips back.
    api.get.mockResolvedValue(me(alice))
    await authChanged(firebaseUser('Alice@Example.com'))

    expect(auth.profile?.uid).toBe('u-alice')
    expect(readyValues).toEqual([true])
    expect(startAutoSync).toHaveBeenCalledOnce()
  })

  test('a cached profile with nothing in Dexie behind it waits for Firebase, as before', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(alice))
    const auth = useAuthStore()

    await auth.startRemoteAuth()

    expect(auth.ready).toBe(false)
    expect(auth.profile).toBeNull()
  })

  test('no session any more: the login screen, and the cache stops standing in for one', async () => {
    await usedBefore(alice)
    const auth = useAuthStore()
    await auth.startRemoteAuth()

    await authChanged(null)

    expect(auth.ready).toBe(true)
    expect(auth.profile).toBeNull()
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
  })

  test('Firebase restores another account: the cached profile goes off screen until that one’s loads', async () => {
    await usedBefore(alice)
    const auth = useAuthStore()
    await auth.startRemoteAuth()

    let answer!: (value: unknown) => void
    api.get.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const settled = authChanged(firebaseUser('bob@example.com'))
    await vi.waitFor(() => expect(api.get).toHaveBeenCalled())

    expect(auth.profile).toBeNull()
    expect(auth.ready).toBe(false)

    answer(me(bob))
    await settled
    expect(auth.profile?.uid).toBe('u-bob')
    expect(auth.ready).toBe(true)
  })

  test('access withdrawn (403): signed out, and the reason stays on the login screen', async () => {
    await usedBefore(alice)
    const auth = useAuthStore()
    await auth.startRemoteAuth()

    api.get.mockRejectedValue({ isAxiosError: true, response: { status: 403, data: { message: 'withdrawn' } } })
    // Firebase tells its listeners about a sign-out asynchronously, as the real one does.
    ;(signOut as Mock).mockImplementation(async () => {
      await Promise.resolve()
      await authChanged(null)
    })
    await authChanged(firebaseUser('alice@example.com'))

    expect(auth.profile).toBeNull()
    expect(auth.ready).toBe(true)
    expect(auth.deniedEmail).toBe('alice@example.com')
    expect(auth.deniedMessage).toBe('withdrawn')
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
  })

  test('offline: the cached profile carries on, but only for its own account', async () => {
    await usedBefore(alice)
    api.get.mockRejectedValue(new Error('Network Error'))

    const auth = useAuthStore()
    await auth.startRemoteAuth()
    await authChanged(firebaseUser('alice@example.com'))
    expect(auth.profile?.uid).toBe('u-alice')

    await authChanged(firebaseUser('bob@example.com'))
    expect(auth.profile).toBeNull()
    expect(auth.deniedMessage).toBe('login.noConnectionNoOfflineProfile')
  })
})

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { isAxiosError } from 'axios'
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut, type Auth, type User } from 'firebase/auth'
import { getFirebaseAuth, googleProvider } from '../firebase'
import http from '../api/http'
import { db } from '../db/schema'
import { startAutoSync } from '../db/sync'
import { locale, preloadLocale, t } from '../i18n'
import { seedFormatSettingsFromBackend } from '../utils/format'
import { seedLocaleSettingFromBackend } from '../i18n/locale'
import type { AppSettings, Profile } from '../types/models'

const CACHE_KEY = 'toomoney:profile'

/**
 * The synthetic profile local mode (see stores/server.ts's goLocalFirstTime)
 * runs as — always the owner of its own single-device data, never persisted
 * or sent anywhere. `uid: 'local'` is what every store's Dexie rows get
 * stamped with as `ownerId`/`participantIds` while in this mode (same code
 * path as a real profile's uid — see stores/accounts.ts etc.).
 */
const LOCAL_PROFILE: Profile = {
  uid: 'local',
  email: '',
  displayName: t('login.localProfileName'),
  photoURL: null,
  color: '#8a8d91',
  role: 'owner',
  isActive: true,
  createdAt: 0,
}

/** Whether two accounts' emails are the same one. A missing email never matches, so it can't vouch for anything. */
function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
}

/**
 * Whether this device already holds data synced for `uid`: this profile's
 * own settings row, or the family's categories, which every signed-in
 * profile has at least once its first boot is through (see db/seed.ts).
 * What lets startRemoteAuth boot without waiting on the network. Never
 * throws: a failed read only means booting the slow way.
 */
async function hasLocalData(uid: string): Promise<boolean> {
  try {
    return (await db.settings.get(uid)) !== undefined || (await db.categories.count()) > 0
  } catch {
    return false
  }
}

function mapProfile(apiUser: {
  id: string
  email: string
  displayName: string
  photoUrl: string | null
  color: string
  role: 'owner' | 'member'
  isActive: boolean
  createdAt: number
}): Profile {
  return {
    uid: apiUser.id,
    email: apiUser.email,
    displayName: apiUser.displayName,
    photoURL: apiUser.photoUrl,
    color: apiUser.color,
    role: apiUser.role,
    isActive: apiUser.isActive,
    createdAt: apiUser.createdAt,
  }
}

/**
 * Firebase Auth (Google sign-in) is only the identity layer, and only in
 * "remote" mode (see stores/server.ts) — "am I allowed in, and who am I"
 * comes from the backend's own `users` table, GET /api/auth/me, which also
 * bootstraps the very first owner and 403s anyone not yet provisioned (see
 * backend/src/middleware/auth.js). In "local" mode there is no Firebase, no
 * backend, and no such question — see startLocalMode below.
 *
 * Unlike before, this store no longer wires up `onAuthStateChanged` at
 * module scope: which server (if any) this device talks to — and therefore
 * which Firebase project's `auth` even exists — is only known once
 * stores/server.ts has resolved that (see its `init`/`connect`). It calls
 * exactly one of startRemoteAuth/startLocalMode once it has.
 */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const profile = ref<Profile | null>(null)
  const ready = ref(false)
  const deniedEmail = ref<string | null>(null)
  const deniedMessage = ref<string | null>(null)
  const localMode = ref(false)

  const uid = computed(() => profile.value?.uid ?? null)
  const isOwner = computed(() => profile.value?.role === 'owner')

  let stopSync: (() => void) | null = null
  let stopAuthListener: (() => void) | null = null

  // A function rather than `stopSync?.()` inline: another auth callback can
  // start a sync while one is awaiting, which TypeScript's narrowing of the
  // variable after `stopSync = null` doesn't see.
  function stopRunningSync() {
    stopSync?.()
    stopSync = null
  }

  function cacheProfile(p: Profile) {
    localStorage.setItem(CACHE_KEY, JSON.stringify(p))
  }

  function readCachedProfile(): Profile | null {
    try {
      const raw = localStorage.getItem(CACHE_KEY)
      return raw ? (JSON.parse(raw) as Profile) : null
    } catch {
      return null
    }
  }

  function clearCachedProfile() {
    try {
      localStorage.removeItem(CACHE_KEY)
    } catch {
      // Storage unavailable — nothing cached to clear either.
    }
  }

  async function loadProfile(firebaseUser: User, auth: Auth): Promise<void> {
    try {
      const { data } = await http.get('/auth/me')
      profile.value = mapProfile(data.user)
      cacheProfile(profile.value)
      const s = data.settings as
        | Pick<AppSettings, 'baseCurrency' | 'theme' | 'onboarded' | 'language' | 'numberFormat' | 'dateFormat' | 'currencyDisplay'>
        | undefined
      if (s) {
        await db.settings.put({ id: profile.value.uid, baseCurrency: s.baseCurrency, theme: s.theme, onboarded: s.onboarded })
        // One-time adoption of this profile's synced language/number/date/
        // currency-display preference on a device that never chose one of
        // its own (see the seed functions' own doc comments) — a no-op after
        // the first successful login here, since that already fills in the
        // localStorage key each one checks for. Applied live, no reload: the
        // new language's strings are awaited here, before `ready` lets the
        // data load (and seedDefaultsIfEmpty name the default categories).
        // A boot from the cached profile (see startRemoteAuth) is already
        // `ready` by now, but it only happens on a device that logged in
        // before, where both of these are no-ops.
        seedFormatSettingsFromBackend(s)
        if (seedLocaleSettingFromBackend(s.language)) await preloadLocale(locale.value)
      }
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 403) {
        deniedEmail.value = firebaseUser.email
        deniedMessage.value = (error.response.data as { message?: string })?.message ?? null
        clearCachedProfile()
        await firebaseSignOut(auth)
        return
      }
      // Offline (or backend unreachable) on a session that already logged in
      // successfully before — fall back to what GET /api/auth/me returned
      // last time instead of blocking the whole app on a network error.
      // Only that account's own, though: never another account's profile
      // that happens to still be cached on this device.
      const cached = readCachedProfile()
      if (cached && sameEmail(cached.email, firebaseUser.email)) {
        profile.value = cached
      } else {
        profile.value = null
        deniedEmail.value = firebaseUser.email
        deniedMessage.value = t('login.noConnectionNoOfflineProfile')
        return
      }
    }
  }

  /**
   * Called once by stores/server.ts once it has a connected server's Firebase
   * app initialized.
   *
   * A device this profile already uses boots straight from what it has: the
   * profile GET /api/auth/me returned last time, and the data in Dexie. It
   * is `ready` right away, just as it would be offline. Waiting instead
   * would hold the boot splash on network round trips that, in the usual
   * case, tell this device nothing it doesn't already know: Firebase
   * re-checking its stored session with Google (it does so on every start,
   * refreshing an expired ID token first, up to 30 s a request), then
   * /api/auth/me. Both still run, right behind, and only change what's on
   * screen when they disagree: no session any more → the login screen;
   * another account → that account's own boot; access withdrawn (403) →
   * signed out with the reason, same as before.
   *
   * Until Firebase has restored the session there's no ID token to send, so
   * requests made meanwhile wait for it (see src/api/http.ts); the periodic
   * sync only starts once /api/auth/me has answered, as before.
   */
  async function startRemoteAuth(): Promise<void> {
    reset()
    const auth = getFirebaseAuth()
    const cached = readCachedProfile()
    if (cached && (await hasLocalData(cached.uid))) {
      profile.value = cached
      ready.value = true
    }
    stopAuthListener = onAuthStateChanged(auth, async (firebaseUser) => {
      stopRunningSync()
      user.value = firebaseUser

      if (!firebaseUser) {
        // Signed out, whether just now or since the last visit. The cached
        // profile mustn't stand in for a session at the next boot any more.
        // A denial loadProfile just reported is left on screen: its own
        // sign-out is what brought us here.
        clearCachedProfile()
        profile.value = null
        ready.value = true
        return
      }

      deniedEmail.value = null
      deniedMessage.value = null
      // The boot above went ahead with another account's profile than the
      // one Firebase restored: take it off screen while this one's loads,
      // rather than show it under the wrong session.
      if (profile.value && !sameEmail(profile.value.email, firebaseUser.email)) {
        profile.value = null
        ready.value = false
      }

      await loadProfile(firebaseUser, auth)
      // Stopped again here, not only above: another auth change can arrive
      // while loadProfile is awaited, and whichever callback finishes last
      // must be the only one left with a sync running.
      stopRunningSync()
      stopSync = profile.value ? startAutoSync(() => profile.value?.uid ?? null) : null
      ready.value = true
    })
  }

  /** Called once by stores/server.ts's goLocalFirstTime — no Firebase, no backend, no sync: just the synthetic single-device profile, immediately ready. */
  function startLocalMode(): void {
    reset()
    localMode.value = true
    profile.value = LOCAL_PROFILE
    ready.value = true
    // db/sync/outbox.ts's putAndQueue/deleteAndQueue skip the outbox entirely in local
    // mode (there's no server that will ever drain it), but a device that
    // used local mode before that fix can still be sitting on outbox rows
    // from back then — which would otherwise show every record as
    // permanently "pending sync" forever, since nothing will ever push them.
    // Best-effort, one-time cleanup on every local-mode boot.
    void db.outbox.clear().catch((error) => console.warn('[auth] failed to clear stale local-mode outbox', error))
  }

  function reset(): void {
    stopAuthListener?.()
    stopAuthListener = null
    stopRunningSync()
    user.value = null
    profile.value = null
    ready.value = false
    deniedEmail.value = null
    deniedMessage.value = null
    localMode.value = false
  }

  async function signInWithGoogle(): Promise<void> {
    deniedEmail.value = null
    deniedMessage.value = null
    await signInWithPopup(getFirebaseAuth(), googleProvider)
    // onAuthStateChanged (see startRemoteAuth) drives `user`/`profile`/`deniedEmail` from here.
  }

  async function signOutUser(): Promise<void> {
    if (localMode.value) {
      // Nothing to sign out of — "signing out" of local mode just means
      // leaving it, which is handled by stores/server.ts's switchTo (it
      // needs to also decide what to switch TO), not this store alone.
      return
    }
    await firebaseSignOut(getFirebaseAuth())
  }

  return {
    user,
    profile,
    ready,
    deniedEmail,
    deniedMessage,
    localMode,
    uid,
    isOwner,
    signInWithGoogle,
    signOut: signOutUser,
    startRemoteAuth,
    startLocalMode,
    reset,
  }
})

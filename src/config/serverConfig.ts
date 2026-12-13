import axios from 'axios'

/**
 * Persistence + network layer behind "connect this device to a server"
 * (see stores/server.ts for the reactive state, views/ServerSetupView.vue
 * for the UI). Kept dependency-free of Vue/Pinia on purpose: src/api/http.ts
 * reads `getPersistedServerUrl` synchronously at module-eval time (before
 * any store exists) to compute its baseURL, and stores/server.ts's `init()`
 * needs the exact same synchronous read to decide what to boot into.
 */

export interface FirebaseWebConfig {
  apiKey: string
  authDomain: string
  projectId: string
  storageBucket: string
  messagingSenderId: string
  appId: string
}

export interface RemoteConfig {
  firebase: FirebaseWebConfig
  features: { receiptScanning: boolean }
}

const SERVER_URL_KEY = 'toomoney:serverUrl'
const LOCAL_MODE_KEY = 'toomoney:localMode'
const REMOTE_CONFIG_CACHE_KEY = 'toomoney:remoteConfig'

export class RemoteConfigError extends Error {
  code: 'network' | 'invalid' | 'insecure'
  constructor(code: 'network' | 'invalid' | 'insecure', message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Hosts that plain `http:` may reach: this machine itself (a server run next
 * to the app in development), and `.local` mDNS names. Anything else would
 * carry the Firebase ID token and every financial record in clear text over
 * whatever network sits in between — public Wi-Fi included.
 */
function allowsPlainHttp(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    host.endsWith('.local')
  )
}

/**
 * "money.example.com", "https://money.example.com/", "  http://localhost:3100 "
 * all resolve to the same normalized origin (no trailing slash, scheme
 * defaulted to https so a bare domain typed by a user works out of the box).
 * Throws RemoteConfigError('invalid', …) — never returns something unusable —
 * and RemoteConfigError('insecure', …) for `http:` to anything but this
 * machine or a `.local` name (see allowsPlainHttp): a self-hosted server has
 * to sit behind TLS. Only new connections go through this; a device already
 * connected to an `http:` server keeps working with it.
 */
export function normalizeServerUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '')
  if (!trimmed) throw new RemoteConfigError('invalid', 'Server URL is empty')
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new RemoteConfigError('invalid', `Not a valid URL: ${input}`)
  }
  if (url.protocol === 'http:' && !allowsPlainHttp(url.hostname)) {
    throw new RemoteConfigError('insecure', `HTTPS required: ${url.host}`)
  }
  return `${url.protocol}//${url.host}`
}

export function apiBaseUrl(serverUrl: string): string {
  return `${serverUrl}/api`
}

/** Maps a fetchRemoteConfig() failure to an i18n message key (see messages/server.ts) — shared by ServerSetupView and SettingsModal.vue's "change server" flow so both report the same errors the same way. */
export function describeRemoteConfigError(error: unknown): 'server.errorUnreachable' | 'server.errorInvalid' | 'server.errorInsecure' | 'server.errorUnknown' {
  if (error instanceof RemoteConfigError) {
    if (error.code === 'network') return 'server.errorUnreachable'
    if (error.code === 'insecure') return 'server.errorInsecure'
    return 'server.errorInvalid'
  }
  return 'server.errorUnknown'
}

const FETCH_TIMEOUT_MS = 8_000

/**
 * GET {serverUrl}/api/config/public (see backend/src/routers/config.js).
 * Deliberately a bare axios call, not the shared `http` client
 * (src/api/http.ts) — that client's baseURL and Authorization header belong
 * to whatever server is ALREADY connected, and must not leak a token meant
 * for one backend into a probe of a completely different one.
 */
export async function fetchRemoteConfig(serverUrl: string): Promise<RemoteConfig> {
  let data: unknown
  try {
    const response = await axios.get(`${apiBaseUrl(serverUrl)}/config/public`, { timeout: FETCH_TIMEOUT_MS })
    data = response.data
  } catch (cause) {
    throw new RemoteConfigError('network', `Server unreachable: ${(cause as Error).message}`)
  }

  const d = data as { service?: string; firebase?: Partial<FirebaseWebConfig>; features?: { receiptScanning?: boolean } }
  const fb = d?.firebase
  if (d?.service !== 'toomoney-backend' || !fb?.apiKey || !fb?.projectId || !fb?.appId) {
    throw new RemoteConfigError('invalid', 'Not a TooMoney server (unexpected /api/config/public response)')
  }

  return {
    firebase: {
      apiKey: fb.apiKey,
      authDomain: fb.authDomain ?? '',
      projectId: fb.projectId,
      storageBucket: fb.storageBucket ?? '',
      messagingSenderId: fb.messagingSenderId ?? '',
      appId: fb.appId,
    },
    features: { receiptScanning: Boolean(d.features?.receiptScanning) },
  }
}

function readLocalStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocalStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage unavailable (private mode, quota) — the in-memory state this
    // session used still works, it just won't survive a reload.
  }
}

export function getPersistedServerUrl(): string | null {
  return readLocalStorage(SERVER_URL_KEY)
}

export function persistServerUrl(url: string | null): void {
  writeLocalStorage(SERVER_URL_KEY, url)
}

export function getPersistedLocalMode(): boolean {
  return readLocalStorage(LOCAL_MODE_KEY) === '1'
}

export function persistLocalMode(value: boolean): void {
  writeLocalStorage(LOCAL_MODE_KEY, value ? '1' : null)
}

export function getCachedRemoteConfig(): RemoteConfig | null {
  const raw = readLocalStorage(REMOTE_CONFIG_CACHE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as RemoteConfig
  } catch {
    return null
  }
}

export function persistCachedRemoteConfig(config: RemoteConfig | null): void {
  writeLocalStorage(REMOTE_CONFIG_CACHE_KEY, config ? JSON.stringify(config) : null)
}

/**
 * Whether *any* network sync/scan call is meaningful right now — a server
 * URL is persisted, whether or not it's currently reachable. src/db/sync/
 * checks this before every push/pull so local-mode devices (see
 * getPersistedLocalMode) never fire a doomed request against a server that
 * was never configured in the first place.
 */
export function hasConfiguredServer(): boolean {
  return getPersistedServerUrl() !== null
}

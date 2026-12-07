import { shallowRef } from 'vue'
import * as mdi from '@mdi/js'

type MdiModule = Record<string, string>
const icons = mdi as unknown as MdiModule

/** All ~7400 MDI icon names available for pickers (category/account icons). */
export const ICON_NAMES: string[] = Object.keys(icons).sort()

const FALLBACK_ICON = 'mdiHelpCircleOutline'

// ---------- Simple Icons (brand logos) ----------
// A record stores a logo as `si:<slug>` ("si:netflix"); a bare name is an MDI
// icon ("mdiWallet"), as every icon was before logos. The set (~3500 logos,
// ~4.6MB) is a chunk of its own: the service worker precaches it like every
// other file, but it is only loaded into memory when something needs it, the
// icon picker or a record showing a logo (which may be one another family
// member picked). Simple Icons is pinned in package.json; a logo a later
// release drops (brands ask for removals) then just draws nothing.

export const SIMPLE_ICON_PREFIX = 'si:'

export interface SimpleIcon {
  title: string
  path: string
}

const simpleIcons = shallowRef<ReadonlyMap<string, SimpleIcon> | null>(null)
let simpleIconsLoad: Promise<ReadonlyMap<string, SimpleIcon> | null> | null = null

/** The logos by slug, loaded once. Resolves to null if the chunk can't be loaded; the next call retries. */
export function loadSimpleIcons(): Promise<ReadonlyMap<string, SimpleIcon> | null> {
  simpleIconsLoad ??= import('virtual:simple-icons').then(
    ({ default: rows }) => {
      const set: ReadonlyMap<string, SimpleIcon> = new Map(rows.map(([slug, title, path]) => [slug, { title, path }]))
      simpleIcons.value = set
      return set
    },
    (error: unknown) => {
      console.warn('[icons] Simple Icons failed to load', error)
      simpleIconsLoad = null
      return null
    },
  )
  return simpleIconsLoad
}

/** Whether the logos are in memory. Reactive. */
export function hasSimpleIcons(): boolean {
  return simpleIcons.value !== null
}

export function isSimpleIcon(name: string): boolean {
  return name.startsWith(SIMPLE_ICON_PREFIX)
}

function simpleIcon(name: string): SimpleIcon | undefined {
  // Read reactively, so a render that ran before the set arrived re-runs once it has.
  const set = simpleIcons.value
  if (!set) {
    void loadSimpleIcons()
    return undefined
  }
  return set.get(name.slice(SIMPLE_ICON_PREFIX.length))
}

/**
 * The SVG path (24×24 box) for an icon name. An unknown MDI name gets a "?"
 * icon; a logo is empty while its set loads, and stays empty if this Simple
 * Icons release doesn't have it.
 */
export function getIconPath(name: string | undefined | null): string {
  if (name && isSimpleIcon(name)) return simpleIcon(name)?.path ?? ''
  if (name && icons[name]) return icons[name]
  return icons[FALLBACK_ICON]
}

/** Human-friendly label: "mdiSilverwareForkKnife" -> "Silverware Fork Knife", "si:netflix" -> "Netflix". */
export function iconLabel(name: string): string {
  if (isSimpleIcon(name)) return simpleIcon(name)?.title ?? name.slice(SIMPLE_ICON_PREFIX.length)
  return name
    .replace(/^mdi/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
}

/** Curated shortlist shown before the user types a search query (finance/lifestyle relevant). */
export const POPULAR_ICONS: string[] = [
  'mdiFridgeOutline', 'mdiSilverwareForkKnife', 'mdiCoffeeOutline', 'mdiFoodAppleOutline',
  'mdiTicketOutline', 'mdiMovieOpenOutline', 'mdiGamepadVariantOutline', 'mdiBeerOutline',
  'mdiBus', 'mdiCarOutline', 'mdiTaxi', 'mdiTrainCar', 'mdiAirplane', 'mdiGasStationOutline',
  'mdiShoppingOutline', 'mdiCartOutline', 'mdiBagPersonalOutline', 'mdiHanger', 'mdiTshirtCrewOutline',
  'mdiGiftOutline', 'mdiGiftOpenOutline', 'mdiWeb', 'mdiCellphone', 'mdiWifi',
  'mdiHomeOutline', 'mdiLightbulbOutline', 'mdiWaterOutline', 'mdiSofaOutline', 'mdiToolboxOutline',
  'mdiMedicalBag', 'mdiPill', 'mdiHeartPulse', 'mdiToothOutline', 'mdiDumbbell',
  'mdiChartLine', 'mdiSchoolOutline', 'mdiBookOpenPageVariantOutline', 'mdiEmoticonOutline',
  'mdiFaceWomanShimmerOutline', 'mdiSpa', 'mdiPaw', 'mdiBabyCarriage', 'mdiHumanMaleFemaleChild',
  'mdiCashMultiple', 'mdiBriefcaseOutline', 'mdiBank', 'mdiPiggyBankOutline', 'mdiCreditCardOutline',
  'mdiHandshakeOutline', 'mdiChartDonut', 'mdiWalletOutline', 'mdiCarWrench', 'mdiUmbrellaOutline',
  'mdiDotsHorizontalCircleOutline', 'mdiStarOutline', 'mdiHeartOutline', 'mdiPartyPopper',
]

/** Logos shown after POPULAR_ICONS, once the set has loaded: payments, subscriptions, everyday brands. */
export const POPULAR_LOGOS: string[] = [
  'si:visa', 'si:mastercard', 'si:applepay', 'si:googlepay', 'si:paypal', 'si:revolut', 'si:wise', 'si:binance',
  'si:netflix', 'si:youtube', 'si:spotify', 'si:icloud', 'si:apple', 'si:google', 'si:steam', 'si:playstation',
  'si:telegram', 'si:viber', 'si:whatsapp', 'si:instagram', 'si:tiktok', 'si:claude',
  'si:uber', 'si:glovo', 'si:mcdonalds', 'si:kfc', 'si:starbucks', 'si:ikea', 'si:lidl', 'si:zara',
  'si:shell', 'si:airbnb', 'si:bookingdotcom', 'si:ryanair', 'si:wizzair', 'si:duolingo',
]

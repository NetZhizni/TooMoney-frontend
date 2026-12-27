// Captures the README screenshots and animations from a running build of the
// app (see README.md next to this file):
//
//   node capture.mjs [en] [uk] [screens] [gifs] [hero]
//
// With no language, both; with no kind, all three. Everything is written to
// docs/media/<lang>/. The app is onboarded in offline mode, so no server or
// sign-in is involved, then filled with the demo family from demo-seed.mjs.
import { chromium } from 'playwright'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { seedDemo } from './demo-seed.mjs'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:4173'
const OUT_ROOT = fileURLToPath(new URL('../../docs/media/', import.meta.url))
const args = process.argv.slice(2)
const LANGS = args.filter((a) => a === 'en' || a === 'uk')
const KINDS = args.filter((a) => ['screens', 'gifs', 'hero'].includes(a))
const langs = LANGS.length ? LANGS : ['en', 'uk']
/** SCENES=tour,family limits the animations to those. */
const SCENES = process.env.SCENES?.split(',')
const wants = (scene) => !SCENES || SCENES.includes(scene)
const kinds = KINDS.length ? KINDS : ['screens', 'gifs', 'hero']

/** Phone viewport: what the screenshots and animations are taken at. */
const PHONE = { width: 390, height: 844, scale: 2 }
/** Width of the animations, in pixels: about 1.4× the width the README shows them at. */
const GIF_WIDTH = 400

const TEXT = {
  en: {
    language: 'English', next: 'Continue', offline: /Work offline/, clean: 'Start with a clean slate',
    cafes: 'Cafes & restaurants', addOperation: /Add transaction/, notePlaceholder: 'e.g. Weekly groceries', note: 'Pizza with friends',
    partner: 'Olena', all: 'All', newAccount: 'New account', choose: 'Choose', searchOtherLanguage: 'кава', searchBrand: 'netflix', accountName: 'Netflix',
  },
  uk: {
    language: 'Українська', next: 'Продовжити', offline: /без сервера/, clean: /чистого аркуша/,
    cafes: 'Кафе і ресторани', addOperation: /Додати операцію/, notePlaceholder: 'Напр. Продукти на тиждень', note: 'Піца з друзями',
    partner: 'Олена', all: 'Всі', newAccount: 'Новий рахунок', choose: 'Обрати', searchOtherLanguage: 'coffee', searchBrand: 'netflix', accountName: 'Netflix',
  },
}

// --- browser -----------------------------------------------------------------

/** A finger-sized dot shown where the next tap lands, so the animations read as taps. */
function installTouchIndicator() {
  window.__touchDown = (x, y) => {
    let dot = document.getElementById('__touch')
    if (!dot) {
      dot = document.createElement('div')
      dot.id = '__touch'
      document.documentElement.appendChild(dot)
    }
    dot.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;
      background:rgba(60,60,67,.30);box-shadow:0 0 0 2px rgba(255,255,255,.9),0 2px 10px rgba(0,0,0,.25);
      pointer-events:none;z-index:2147483647;transform:scale(.4);opacity:0;transition:transform .16s ease-out,opacity .16s ease-out`
    void dot.offsetWidth
    dot.style.transform = 'scale(1)'
    dot.style.opacity = '1'
  }
  window.__touchUp = () => {
    const dot = document.getElementById('__touch')
    if (!dot) return
    dot.style.transition = 'transform .35s ease-out,opacity .35s ease-out'
    dot.style.transform = 'scale(1.6)'
    dot.style.opacity = '0'
  }
}

/** A fresh browser with the app onboarded in offline mode and filled with the demo family. */
async function openApp(lang, { scheme = 'light', width = PHONE.width, height = PHONE.height, scale = PHONE.scale, mobile = true } = {}) {
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale: lang === 'uk' ? 'uk-UA' : 'en-US',
    colorScheme: scheme,
    timezoneId: 'Europe/Kyiv',
    serviceWorkers: 'block',
  })
  await context.addInitScript(installTouchIndicator)
  const page = await context.newPage()
  page.on('pageerror', (error) => console.warn(`[${lang}] page error:`, error.message))
  const t = TEXT[lang]
  await page.goto(APP_URL + '/')
  await page.getByText(t.language, { exact: true }).click()
  await page.getByRole('button', { name: t.next }).click()
  await page.getByText('(UAH)').first().click()
  const next = page.getByRole('button', { name: t.next })
  if (await next.count()) await next.first().click()
  await page.getByRole('button', { name: t.offline }).click()
  await page.getByRole('button', { name: t.clean }).click()
  await page.waitForURL('**/categories')
  await page.waitForTimeout(1500)
  await page.evaluate(seedDemo, { lang })
  await page.reload()
  await settle(page, 2500)
  return { browser, page, t }
}

async function settle(page, ms = 1500) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(ms)
}

async function go(page, path) {
  await page.goto(APP_URL + path)
  await settle(page)
}

/** Taps the middle of `target`, showing the touch dot first. */
async function tap(page, target, { lead = 380, after = 650 } = {}) {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new Error(`nothing to tap: ${target}`)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.evaluate(([x, y]) => window.__touchDown(x, y), [x, y])
  await page.waitForTimeout(lead)
  await page.mouse.click(x, y)
  await page.evaluate(() => window.__touchUp())
  await page.waitForTimeout(after)
}

const dialog = (page) => page.locator('[role=dialog]').last()
const key = (page, label) => page.locator('.keypad .key').filter({ hasText: new RegExp(`^${label.replace(/[+*]/g, '\\$&')}$`) })
const navTab = (page, path) => page.locator(`nav a[href="${path}"]`).last()

async function smoothScroll(page, top) {
  await page.evaluate((top) => document.querySelector('.view-scroll')?.scrollBy({ top, behavior: 'smooth' }), top)
  await page.waitForTimeout(900)
}

// --- images ------------------------------------------------------------------

async function outDir(lang) {
  const dir = `${OUT_ROOT}${lang}/`
  await mkdir(dir, { recursive: true })
  return dir
}

async function savePng(path, buffer) {
  const png = await sharp(buffer).png({ palette: true, quality: 95, effort: 10, compressionLevel: 9 }).toBuffer()
  await writeFile(path, png)
  console.log(`  ${path.slice(OUT_ROOT.length)}  ${(png.length / 1024).toFixed(0)} KB`)
}

async function snap(page, dir, name) {
  await page.waitForTimeout(600)
  await savePng(`${dir}${name}.png`, await page.screenshot())
}

/**
 * Records what the page shows while `actions` run, through the DevTools
 * screencast: a frame only when something changed, each with its time, so
 * pauses cost nothing in the file.
 */
async function record(page, actions, { lead = 700, tail = 1600 } = {}) {
  const cdp = await page.context().newCDPSession(page)
  const frames = []
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data: Buffer.from(data, 'base64'), at: metadata.timestamp * 1000 })
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: PHONE.width * PHONE.scale, maxHeight: PHONE.height * PHONE.scale, everyNthFrame: 1 })
  const start = Date.now()
  await page.waitForTimeout(lead)
  await actions()
  await page.waitForTimeout(tail)
  const end = Date.now()
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  return { frames, start, end }
}

/** Resamples the recording to a steady frame rate, merges repeated frames and writes a looping GIF. */
async function saveGif(path, { frames, start, end }, { fps = 15 } = {}) {
  if (!frames.length) throw new Error(`no frames recorded for ${path}`)
  const step = 1000 / fps
  const picked = []
  let index = 0
  for (let at = start; at < end; at += step) {
    while (index + 1 < frames.length && frames[index + 1].at <= at) index++
    const last = picked.at(-1)
    if (last && last.index === index) last.duration += step
    else picked.push({ index, duration: step })
  }
  const images = await Promise.all(picked.map(({ index }) => sharp(frames[index].data).resize({ width: GIF_WIDTH }).png().toBuffer()))
  const gif = await sharp(images, { join: { animated: true } })
    // A higher interFrameMaxError makes smaller files but leaves traces of closed sheets and of the touch dot.
    .gif({ delay: picked.map(({ duration }) => Math.max(20, Math.round(duration / 10) * 10)), loop: 0, effort: 10, dither: 0.6, interFrameMaxError: 2, interPaletteMaxError: 6 })
    .toBuffer()
  await writeFile(path, gif)
  console.log(`  ${path.slice(OUT_ROOT.length)}  ${picked.length} frames, ${((end - start) / 1000).toFixed(1)} s, ${(gif.length / 1024).toFixed(0)} KB`)
}

// --- screenshots -------------------------------------------------------------

async function captureScreens(lang) {
  const dir = await outDir(lang)
  {
    const { browser, page, t } = await openApp(lang)
    await snap(page, dir, 'categories')
    await go(page, '/operations')
    await snap(page, dir, 'transactions')
    await go(page, '/budget')
    await snap(page, dir, 'budget')
    await go(page, '/overview')
    await snap(page, dir, 'overview')
    await go(page, '/accounts')
    await page.locator('.segmented-control-btn').nth(1).click()
    await snap(page, dir, 'accounts')
    await go(page, '/recurring')
    await snap(page, dir, 'recurring')

    await go(page, '/categories')
    await page.getByText(t.cafes, { exact: true }).first().click()
    await page.waitForTimeout(700)
    await dialog(page).getByRole('button', { name: t.addOperation }).click()
    await page.waitForTimeout(700)
    for (const label of ['1', '2', '0', '+', '6', '5']) await key(page, label).click()
    await snap(page, dir, 'form')

    await go(page, '/categories')
    await page.locator('header button').first().click()
    await snap(page, dir, 'family')
    await browser.close()
  }
  {
    const { browser, page } = await openApp(lang, { scheme: 'dark' })
    await snap(page, dir, 'categories-dark')
    for (const [path, name] of [['/operations', 'transactions-dark'], ['/budget', 'budget-dark'], ['/overview', 'overview-dark']]) {
      await go(page, path)
      await snap(page, dir, name)
    }
    await browser.close()
  }
  {
    const { browser, page } = await openApp(lang, { width: 1280, height: 800, scale: 1.5, mobile: false })
    await snap(page, dir, 'desktop')
    await browser.close()
  }
}

// --- animations --------------------------------------------------------------

async function captureGifs(lang) {
  const dir = await outDir(lang)
  const { browser, page, t } = await openApp(lang)

  // A tour of the five main pages, and back a month on the categories page.
  await go(page, '/categories')
  if (wants('tour')) await saveGif(`${dir}tour.gif`, await record(page, async () => {
    await tap(page, navTab(page, '/operations'), { after: 1100 })
    await smoothScroll(page, 420)
    await tap(page, navTab(page, '/budget'), { after: 1300 })
    await tap(page, navTab(page, '/overview'), { after: 900 })
    await smoothScroll(page, 520)
    await tap(page, navTab(page, '/accounts'), { after: 1100 })
    await tap(page, navTab(page, '/categories'), { after: 1100 })
    await tap(page, page.locator('.period-row .chevron').first(), { after: 1300 })
  }))

  // Adding an expense: a category, the keypad's own arithmetic, a note.
  await go(page, '/categories')
  if (wants('add-expense')) await saveGif(`${dir}add-expense.gif`, await record(page, async () => {
    await tap(page, page.getByText(t.cafes, { exact: true }).first(), { after: 800 })
    await tap(page, dialog(page).getByRole('button', { name: t.addOperation }), { after: 800 })
    for (const label of ['1', '2', '0', '+', '6', '5']) await tap(page, key(page, label), { lead: 220, after: 230 })
    await tap(page, page.getByPlaceholder(t.notePlaceholder), { after: 300 })
    await page.keyboard.type(t.note, { delay: 70 })
    await page.waitForTimeout(500)
    await tap(page, page.locator('.keypad .key.submit'), { after: 700 })
    const submit = page.locator('.keypad .key.submit')
    if (await submit.count()) await tap(page, submit, { after: 1200 })
  }))

  // The family: someone else's view (read-only), then everyone together.
  await go(page, '/categories')
  if (wants('family')) await saveGif(`${dir}family.gif`, await record(page, async () => {
    await tap(page, page.locator('header button').first(), { after: 900 })
    await tap(page, dialog(page).getByText(t.partner, { exact: true }), { after: 1600 })
    await tap(page, page.locator('header button').first(), { after: 900 })
    await tap(page, dialog(page).getByText(t.all, { exact: true }), { after: 1800 })
  }))

  // Icons: search in another language, then a brand logo.
  await go(page, '/accounts')
  if (wants('icons')) await saveGif(`${dir}icons.gif`, await record(page, async () => {
    await tap(page, page.locator('.fab--secondary'), { after: 700 })
    await tap(page, dialog(page).getByRole('button', { name: t.newAccount }), { after: 800 })
    await tap(page, page.locator('.icon-preview'), { after: 900 })
    const search = dialog(page).locator('.picker .search')
    await tap(page, search, { after: 200 })
    await page.keyboard.type(t.searchOtherLanguage, { delay: 140 })
    await page.waitForTimeout(1400)
    await search.fill('')
    await page.keyboard.type(t.searchBrand, { delay: 120 })
    await page.waitForTimeout(900)
    await tap(page, dialog(page).locator('.picker .grid .cell').first(), { after: 900 })
    await tap(page, dialog(page).getByRole('button', { name: t.choose, exact: true }), { after: 900 })
    await tap(page, page.getByRole('textbox').first(), { after: 200 })
    await page.keyboard.type(t.accountName, { delay: 90 })
    await page.waitForTimeout(800)
  }))

  await browser.close()
}

// --- hero --------------------------------------------------------------------

/** One phone: the screenshot with rounded corners and a thin edge, at `width`. */
async function phone(file, width, dark) {
  const meta = await sharp(file).metadata()
  const height = Math.round((meta.height * width) / meta.width)
  const radius = Math.round(width * 0.11)
  const mask = Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" fill="#fff"/></svg>`)
  const edge = Buffer.from(`<svg width="${width}" height="${height}"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${radius - 1}" fill="none" stroke="${dark ? '#3a3a3c' : '#d1d1d6'}" stroke-width="2"/></svg>`)
  const image = await sharp(file)
    .resize({ width })
    .composite([{ input: mask, blend: 'dest-in' }, { input: edge }])
    .png()
    .toBuffer()
  return { image, width, height, radius }
}

async function captureHero(lang) {
  const dir = await outDir(lang)
  const screens = [['categories', false], ['transactions-dark', true], ['budget', false], ['overview-dark', true]]
  const width = 360
  const gap = 36
  const margin = 40
  const phones = await Promise.all(screens.map(([name, dark]) => phone(`${dir}${name}.png`, width, dark)))
  const height = phones[0].height
  const canvasWidth = margin * 2 + phones.length * width + (phones.length - 1) * gap
  const canvasHeight = margin * 2 + height
  const shadows = phones
    .map((p, i) => `<rect x="${margin + i * (width + gap)}" y="${margin + 10}" width="${width}" height="${height}" rx="${p.radius}" fill="rgba(0,0,0,.22)" filter="url(#blur)"/>`)
    .join('')
  const shadowLayer = Buffer.from(
    `<svg width="${canvasWidth}" height="${canvasHeight}"><defs><filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter></defs>${shadows}</svg>`,
  )
  const hero = await sharp({ create: { width: canvasWidth, height: canvasHeight, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: shadowLayer }, ...phones.map((p, i) => ({ input: p.image, left: margin + i * (width + gap), top: margin }))])
    .png()
    .toBuffer()
  await savePng(`${dir}hero.png`, hero)
}

/** The 1280×640 card GitHub shows when the repository is shared (Settings → Social preview); English only. */
async function captureSocialPreview() {
  const dir = await outDir('en')
  const width = 1280
  const height = 640
  const phoneWidth = 250
  const phones = await Promise.all([['categories', false], ['budget-dark', true]].map(([name, dark]) => phone(`${dir}${name}.png`, phoneWidth, dark)))
  const logo = await sharp(fileURLToPath(new URL('../../public/favicon.svg', import.meta.url))).resize({ width: 92 }).png().toBuffer()
  const text = Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#f2f2f7"/>
    <text x="80" y="300" font-family="Noto Sans, sans-serif" font-size="76" font-weight="700" fill="#1c1c1e">TooMoney</text>
    <text x="82" y="362" font-family="Noto Sans, sans-serif" font-size="30" fill="#3a3a3c">Family finance tracker that works offline</text>
    <text x="82" y="420" font-family="Noto Sans, sans-serif" font-size="22" fill="#6e6e73">Accounts · budgets · receipts · any currency · 21 languages</text>
    <text x="82" y="456" font-family="Noto Sans, sans-serif" font-size="22" fill="#6e6e73">Open source · self-hosted or fully on your device</text>
  </svg>`)
  const top = Math.round((height - phones[0].height) / 2)
  const shadows = Buffer.from(`<svg width="${width}" height="${height}"><defs><filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter></defs>
    ${phones.map((p, i) => `<rect x="${760 + i * 230}" y="${top + 40 * (1 - i) + 12}" width="${phoneWidth}" height="${p.height}" rx="${p.radius}" fill="rgba(0,0,0,.25)" filter="url(#b)"/>`).join('')}</svg>`)
  const card = await sharp(text)
    .composite([
      { input: logo, left: 80, top: 132 },
      { input: shadows },
      ...phones.map((p, i) => ({ input: p.image, left: 760 + i * 230, top: top + 40 * (1 - i) })),
    ])
    .png()
    .toBuffer()
  await savePng(`${OUT_ROOT}social-preview.png`, card)
}

// --- main --------------------------------------------------------------------

for (const lang of langs) {
  console.log(`${lang}:`)
  if (kinds.includes('screens')) await captureScreens(lang)
  if (kinds.includes('gifs')) await captureGifs(lang)
  if (kinds.includes('hero')) await captureHero(lang)
  if (kinds.includes('hero') && lang === 'en') await captureSocialPreview()
}

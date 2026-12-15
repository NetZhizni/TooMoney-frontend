# README screenshots and animations

`capture.mjs` recreates everything in `docs/media/` from a running build of the app, so the README can follow the UI after it changes. It onboards the app in offline mode (no server or sign-in), fills it with a demo family from `demo-seed.mjs`, then takes the screenshots, records the animations and builds the hero image, in English and Ukrainian.

The demo data is made relative to today and with a fixed random seed, so two runs on the same day match.

## Running it

```bash
# in the repository root: build the app and serve it on http://127.0.0.1:4173
npm run build
npx vite preview --host 127.0.0.1

# in another terminal, here
cd scripts/readme-media
npm install
npx playwright install chromium
npm run capture
```

`npm run capture -- en gifs` limits the run to one language and one kind (`screens`, `gifs` or `hero`; `hero` is made from the screenshots). `SCENES=add-expense,family` limits the animations, and `APP_URL` points it at another address.

This folder is its own small package, so the app's dependencies stay as they are.

## What it makes

| File | What |
| --- | --- |
| `hero.png` | Four phones, light and dark, for the top of the README |
| `categories.png`, `transactions.png`, `budget.png`, `overview.png`, `accounts.png`, `recurring.png`, `form.png`, `family.png` | Phone screenshots, 390×844 at 2× |
| `*-dark.png` | The same pages in the dark theme |
| `desktop.png` | 1280×800 at 1.5× |
| `tour.gif`, `add-expense.gif`, `family.gif`, `icons.gif` | Animations, 400 px wide, 15 fps |
| `../social-preview.png` | The 1280×640 card for GitHub's Settings → Social preview (English only, made with `hero`) |

Screenshots are saved as palette PNGs, and animations keep a frame only when the screen changed. A grey dot marks each tap.

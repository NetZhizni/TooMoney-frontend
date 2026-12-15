# Publishing to Google Play (TWA)

The app is already a fully installable PWA (manifest + service worker +
maskable icons), so the path to Google Play is to wrap it in a **Trusted Web
Activity** rather than rewrite anything — a TWA renders the site in real
Chrome, so IndexedDB/Dexie sync, `getUserMedia` receipt capture, and
clipboard paste all keep working unchanged. No Capacitor/Cordova needed
unless native-only features (biometric app-lock, OS push notifications,
home-screen widgets) get planned later — those layer on top of the same Vue
code without a rewrite either.

**Prerequisite: pick one canonical HTTPS domain first.** The repo currently
has two live deploy targets — Firebase Hosting (`toomoney.web.app`,
auto-deployed by `.github/workflows/firebase-hosting-merge.yml`) and the
self-hosted Docker/nginx image on your own domain. Whichever one is chosen
becomes the app's permanent identity in Play Console (Digital Asset Links +
package name), so it isn't meant to change post-launch.

Once a domain is picked:

1. **Generate the Android package** — easiest via [PWABuilder](https://www.pwabuilder.com)
   (paste the site URL, no local Android SDK/JDK needed; it can generate a
   signing key for you) or, if a local Android toolchain is available,
   `npx @bubblewrap/cli init --manifest=https://<domain>/manifest.webmanifest`.
2. **Host Digital Asset Links** at `https://<domain>/.well-known/assetlinks.json`
   with the SHA-256 fingerprint PWABuilder/Bubblewrap prints for the signing
   key — see `public/.well-known/assetlinks.json` in this repo, which both
   deploy targets already serve correctly as a static file (nginx's
   `try_files` and Firebase Hosting's exact-file match both take priority
   over the SPA catch-all rewrite, so no server config changes are needed).
   Without this file matching, the TWA falls back to showing a browser
   address bar instead of a full-screen app.
3. **Play Console setup**: privacy policy URL, the Data Safety form (this app
   collects financial data + Google account info, and shares data across
   family members — answer accordingly), Play App Signing enrollment.
4. **Content updates ship as normal web deploys** — no store review needed
   unless the native shell itself (icons, manifest identity, asset links)
   changes.

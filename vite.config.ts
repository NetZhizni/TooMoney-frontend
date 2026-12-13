import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { iconData } from './plugins/iconData.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    iconData(),
    VitePWA({
      // 'prompt' (not 'autoUpdate'): a new SW installs and waits — we decide
      // when to activate it, so the user can be asked first (see
      // src/pwa/updateService.ts + UpdateToast.vue) instead of the app
      // silently swapping code under them mid-session.
      registerType: 'prompt',
      // Without this, `npm run dev` never registers a service worker at all
      // (only a production build does), so Chrome/Android never consider the
      // app installable and it can only ever open as a normal browser tab —
      // this is what "standalone" actually depends on, not the manifest alone.
      devOptions: {
        enabled: true,
        type: 'module',
        // In dev, Vite serves files on the fly instead of writing them to
        // disk, so dev-dist/ only ever contains the generated sw.js /
        // workbox-*.js — which globPatterns below explicitly excludes. That
        // leaves nothing to match, so workbox always logs a "glob pattern
        // doesn't match any files" warning here. It's expected and harmless
        // (production builds glob the real dist/ and precache fine) —
        // suppressed so it doesn't look like a real problem on every dev run.
        suppressWarnings: true,
      },
      // favicon.svg/icons.svg/apple-touch-icon.png already match the
      // globPatterns below (svg/png), so listing them again in includeAssets
      // only duplicated them in the precache manifest — removed.
      manifest: {
        // Explicit id/scope (Bubblewrap/PWABuilder read these when generating
        // the Android package) — kept equal to start_url so the TWA's app
        // identity stays stable across manifest edits, not left to each
        // tool's own default-inference.
        id: '/',
        scope: '/',
        name: 'TooMoney',
        short_name: 'TooMoney',
        description: 'Застосунок для ведення сімейних фінансів',
        lang: 'uk',
        theme_color: '#2a78d6',
        background_color: '#f0f0f2',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // A long press on the installed app's icon (Android, desktop Chrome/Edge;
        // iOS ignores them). OperationsDataView.vue opens what `action` names
        // (see utils/launchAction.ts). The manifest isn't localized, hence uk.
        // Icons: a white @mdi/svg glyph on the theme color, 96x96.
        shortcuts: [
          { name: 'Нова витрата', short_name: 'Витрата', url: '/operations?action=expense', icons: [{ src: '/shortcut-expense-96.png', sizes: '96x96', type: 'image/png' }] },
          { name: 'Новий дохід', short_name: 'Дохід', url: '/operations?action=income', icons: [{ src: '/shortcut-income-96.png', sizes: '96x96', type: 'image/png' }] },
          { name: 'Сканувати чек', short_name: 'Чек', url: '/operations?action=scan', icons: [{ src: '/shortcut-scan-96.png', sizes: '96x96', type: 'image/png' }] },
        ],
      },
      workbox: {
        // registerType 'prompt' leaves `skipWaiting` off by default (correct —
        // the new SW only activates once the user confirms in the update
        // toast), but it also leaves `clientsClaim` off. Without clientsClaim,
        // the tab that triggered the update never fires `controllerchange`
        // (only *other*, not-yet-controlled tabs would), so the reload that
        // src/pwa/updateService.ts waits for never happens — the SW keeps
        // re-finding the same "new" version on every hourly check, which
        // looked like an infinite update loop that only a hard reload broke
        // out of. clientsClaim just lets the already user-approved, already
        // active worker take over the open tab so that reload can fire.
        clientsClaim: true,
        // SPA fallback: any non-precached navigation still resolves to the
        // shell so client-side routing keeps working offline.
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // The icon chunks (the full @mdi/js set, ~2.7MB, and the Simple Icons
        // logos, ~4.7MB) are large but compress well. Raise the precache
        // limit so neither is silently skipped from offline caching, with
        // room for Simple Icons to grow between the releases we pin.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        // Every `<style lang="scss">` block gets the shared mixins for free,
        // so components just `@include` them without a manual `@use` line.
        additionalData: `@use "@/styles/mixins" as *;`,
      },
    },
  },
  server: {
    port: 8099,
    proxy: {
      '/api': {
        target: 'http://localhost:3100',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 8099,
  },
  build: {
    // Two intentionally large, well-compressing data chunks: the full @mdi/js
    // set (~2.7MB) and the Simple Icons logos (~4.7MB, plugins/iconData.ts).
    chunkSizeWarningLimit: 5200,
    rolldownOptions: {
      // Content hashes only, so a file keeps its URL until its content
      // changes: a deploy then makes the service worker re-download just the
      // files that changed, not the whole precache.
      output: {
        entryFileNames: 'js/[name]-[hash].js',
        chunkFileNames: 'chunk/[hash].js',
        assetFileNames: 'assets/[hash][extname]',
        // Dependencies out of the entry chunk, into chunks of their own. The
        // entry changes on every deploy (it holds the router, which names
        // every lazy chunk by its hash), and everything that was bundled
        // into it changed with it; these chunks keep their URLs until the
        // dependency itself is upgraded. `entriesAware` sorts the vendor
        // modules by which entries use them, so a library only a lazy route
        // needs (echarts) stays in a lazy chunk instead of joining the ones
        // loaded at startup.
        codeSplitting: {
          groups: [
            { name: 'icons', test: /[\\/]node_modules[\\/]@mdi[\\/]js[\\/]/, priority: 2 },
            { name: 'vendor', test: /[\\/]node_modules[\\/]/, priority: 1, entriesAware: true },
          ],
        },
      },
    },
  },
})

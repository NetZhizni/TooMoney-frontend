# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

TooMoney is an offline-first family finance tracker PWA: Vue 3 (`<script setup>`) + TypeScript + Vite + Pinia + Dexie (IndexedDB). The backend (Express/PostgreSQL) is a separate repo at `../TooMoney-backend` (the README calls it `../backend`). Firebase is used **only** for Google sign-in.

## Commands

```bash
npm run dev          # http://localhost:8099, proxies /api -> http://localhost:3100
npm run type-check   # vue-tsc -b: the app, the Vite configs and the tests (tsconfig.vitest.json, with Node types); no ESLint/Prettier, so this is the lint step
npm run build        # vite build; does NOT type-check, so run type-check separately
npm test             # vitest run (all src/**/*.test.ts)
npx vitest run src/db/sync/__tests__/outbox.test.ts   # one file
npx vitest run -t "write the record"                   # tests matching a name
```

Tests (`vitest.config.ts`) run in a `node` environment without the Vue SFC plugin, so only plain `.ts` modules are testable, not `.vue` components. `src/test/setup.ts` installs `fake-indexeddb` (tests hit a real Dexie DB) and stubs `navigator.onLine`. Sync tests typically `vi.mock` `api/http` and `config/serverConfig` (`hasConfiguredServer`), then clear every `db.tables` in `beforeEach`.

Type checking is strict, with `noUnusedLocals`/`noUnusedParameters` and `erasableSyntaxOnly`, so no `enum`, `namespace` or constructor parameter properties. Code style: no semicolons, single quotes, 2-space indent, long lines.

## Architecture

### Offline-first data flow
- **Dexie is the source of truth for the UI.** Every read and write goes through Dexie (`src/db/schema.ts`), never directly to the network. Schema changes are made by adding a new `this.version(N)` block (with `.upgrade()` for backfills); never edit an existing version.
- **Entity stores** (`stores/accounts.ts`, `categories.ts`, `tags.ts`, `transactions.ts`, `templates.ts`, `budgets.ts`, `receipts.ts`) wrap `src/db/useSyncedCollection.ts`: a `liveQuery` view plus `put`/`removeLocal`/`removeManyLocal`, which write to Dexie and enqueue into `db.outbox` in one transaction (`putAndQueue`/`deleteAndQueue`). Use `removeManyLocal` for bulk deletes, because per-row deletes re-run the liveQuery each time (O(n²)).
- **Sync engine** `src/db/sync/` is imported only through its `index.ts`. `outbox.ts` pushes, `pull.ts` pulls deltas (`?since=`, family-wide `scope: 'all'`), `orchestrator.ts` schedules, `issues.ts` keeps server-refused changes (`db.syncIssues`), `clock.ts` stamps edits on the server's clock (`editedAt`, last edit wins), and `lock.ts` is the cross-tab mutex. Every upsert is an idempotent full-record POST keyed by a client UUIDv7 (`utils/id.ts`). Deletes are soft on the server (`deletedAt` tombstones).
- `db/sync/registry.ts` maps Dexie tables to REST paths (`RESOURCE_PATH`), lists `SYNC_ENTITIES`, and mirrors the backend's delete cascades (`DELETE_CASCADES`). Keep these in sync with the backend's hooks.
- **To add a synced entity**, update: `SyncableEntity` + a new Dexie version in `schema.ts`, `registry.ts`, a store built on `useSyncedCollection`, the `load()`/`reset()` lists in `App.vue` (`proceedLoadingData`/`resetAllStores`), and `db/backup.ts` (export/import format).
- A store's `all` is a `shallowRef`: its records are plain objects, and only a new array (from the liveQuery) triggers updates. Never mutate a record or `all` in place; write a new record through the store instead. A record that has been through `ref()`/`reactive()` (a component's `editing` ref, the popups store, a form) comes back as a reactive proxy: unwrap it with `toRaw()` before Dexie `put` (a proxy throws `DataCloneError`, which can fail silently), and compare records by `id`, not by identity.

### Server modes
`stores/server.ts` has three modes: `unconfigured` → `views/ServerSetupView.vue`; `remote` → fetches `GET {url}/api/config/public` (`config/serverConfig.ts`) for the Firebase config at runtime; `local` → no network, no auth (synthetic `LOCAL_PROFILE` in `stores/auth.ts`), and every network path bails out via `hasConfiguredServer()`. Builds carry no per-deployment config; `VITE_API_URL` is only a pre-setup fallback. Switching servers wipes Dexie and reloads.

### Family / "View as"
Dexie holds every family member's rows. Profile-scoped stores (accounts, transactions, budgets, receipts) filter by `stores/viewAs.ts` (`effectiveUid`, or `mode === 'all'`). The `all*` stores (`allAccounts`, `allTemplates`, …) read whole tables, for example for cross-profile transfers. Categories and tags are shared family resources, not owner-scoped. Since `liveQuery` doesn't re-run when nothing in the DB changes, `App.vue` re-calls `.load()` on the scoped stores when `viewAs` changes. Every mutating store method starts with `assertWritable()` (`stores/guards.ts`), because viewing another profile is read-only. `stores/admin.ts` (owner-only `/admin`) is the one place that calls the API directly with no offline path.

### App shell
- Auth gating lives in `App.vue`, not the router: it renders Login/Onboarding directly and mounts `RouterView` only once the user is signed in. The router (`router/index.ts`) only guards `/admin` and does a one-time reload on stale-chunk import errors after deploys.
- Boot never waits on the network on a device the profile already uses: `stores/auth.ts`'s `startRemoteAuth` sets the cached profile (`toomoney:profile`) and `ready` at once, while Firebase's session check and `GET /auth/me` run behind and only act when they disagree. Requests made before Firebase restores the session wait for it in `api/http.ts`. Anything on the boot path (`seedDefaultsIfEmpty`, `hasNoOwnDataYet`) reads Dexie first and goes to the network only when it's empty.
- `App.vue` loads all stores after `seedDefaultsIfEmpty`, then runs `templates.runDueGeneration()`. Recurring templates are booked on-device (`db/recurring.ts`, `utils/recurrence.ts`).
- Shared popups (the transaction form, `ConfirmDialog`) are mounted once in `App.vue` and driven by `stores/popups.ts` (`openTransactionForm({...})`). Single-caller modals stay local to their caller. All of them use `components/common/Modal.vue` with an `open` prop so transitions play.
- Short notices with an action ("Undo", "Go to") go through `stores/toasts.ts`, shown by `ActionToast.vue` (mounted once in `App.vue`, in `.toast-stack` with the update toast). Deleting an operation is deferred: `transactions.removeWithUndo` hides it for `UNDO_MS` and only then deletes and queues it, since the server's tombstones are final. Pending deletes are flushed on `pagehide`, when the tab is hidden, and before signing out or switching servers (`flushRemovals`).
- Each open Modal has a browser history entry of its own (`utils/modalHistory.ts`, wired in `composables/useModalTopmost.ts`), so Back closes the topmost popup, even on a PWA's first screen. Close a popup through its owner's state, never with `history.back()`/`go()`; its entry goes by itself. A navigation waits until the entries match the popups that are open (the first guard in `router/index.ts`), so closing a popup and then calling `router.push` in the same handler is safe.
- There is no UI library; components are hand-built (`components/common/*`). Icons are stored as strings on records: `@mdi/js` export names (`'mdiWallet'`) or Simple Icons logos (`'si:netflix'`, a lazily loaded set pinned in `package.json`; a logo a later release drops renders empty), resolved with `utils/icons.ts`'s `getIconPath`. `plugins/iconData.ts` generates the logo and search data as `virtual:` modules. The picker's search (`utils/iconSearch.ts`, `icons/`) matches concepts in `icons/concepts.ts` by their words in all 21 locales (`icons/keywords/*.ts`; the type requires every concept in every file).

### Money and currencies
- Amounts are stored in the entity's own currency. **No rate or converted amount is ever stored.** Conversion happens on read via `composables/useBaseCurrency.ts`'s `toBase(amount, currency, when?)`, which is synchronous and reactive and returns a best guess while that day's rate snapshot loads. An operation's own date is used for statistics, today's rate for balances. Rates come from `db/exchangeRates.ts` (one USD-pivot snapshot per day, cross-rated).
- Today's rates for a figure that is only shown (balance totals, `toBase`) come from `convertLatest`/`resolveLatestSnapshot`, which answer at once from the newest day stored on the device and bump `ratesRevision` when today's own arrive. An async total must read `ratesRevision` (before its first `await`, or as a `watch` source) to pick them up. An amount that gets stored uses `convertAmount`, which waits for the exact day's rate.
- `Transaction.toAmount`/`toCurrency` hold the second side of a cross-currency transfer, or of an expense/income whose category has a different currency than the account (the dual calculator in `AmountKeypad.vue`). Read these through the helpers in `utils/transactionAmounts.ts` (`toAmountCurrency`, `categorySideAmount`, …) and resolve a category's currency with `utils/currencies.ts`'s `resolveCategoryCurrency()`, not the raw fields. Legacy rows may lack them.
- Use `formatMoney` in `utils/format.ts` for display, respecting per-account/category `currencyDisplay` overrides. A total that counted an amount with no rate (`convertLatestOrNull`/`convertAmountOrNull` return `null`; `useBaseCurrency`'s `approximate`) is shown with `formatMoneyApprox` ("≈"); never substitute a 1:1 rate for an amount that gets stored.
- Round sums and products with `roundMoney` (`utils/money.ts`), which works on the decimal figure and never returns `-0`; check entered or computed amounts with `isValidAmount` (the server keeps `numeric(14,2)`, so below `MAX_AMOUNT`).
- Date keys (`'YYYY-MM-DD'`, local day) go through `utils/dateKey.ts` (`dateKey`, `dateFromKey`, `dateKeyToTimestamp`; re-exported by `utils/format.ts`). **Never `new Date(key)`**: a date-only string is read as UTC midnight, which is the previous day west of Greenwich.

### i18n
21 locales in `src/i18n/locales/*.ts`, each a **flat** object (`'common.save': '…'`). `en.ts` is loaded eagerly, is the fallback, and its keys define the `MessageKey` type. The other locales are lazy-loaded chunks. A new key must be added to `en.ts`, and should be added to every other locale file too. Outside components, use `t()`/`tFor()` from `src/i18n`. The product's primary language is Ukrainian, and bug write-ups in `docs/bugs/` are written in Ukrainian.

### Styling and PWA
- **Follow `DESIGN.md` (repo root) for any UI work.** It documents the tokens and the shared global primitives (`.btn*`, `.input`, `.hint`, `.chip`, `.card`, list-row classes, `.option-row`, `.empty`, `.metric`, `.toast`, `.auth-*`) and when to use each. Reuse them instead of restyling locally.
- Every `<style lang="scss">` block gets `src/styles/_mixins.scss` injected automatically (`@include mobile`, `hover`, …), so don't add `@use`. Tokens (colors, the `--fs-*` type scale, radii, shadows) are CSS custom properties in `src/styles/_tokens.scss`, with dark mode via `prefers-color-scheme` and `[data-theme]`, which `App.vue` sets from settings. The global primitives live in the partials that `src/styles/style.scss` imports.
- `src/styles/__tests__/designTokens.test.ts` (part of `npm test`) fails on raw px font sizes, off-scale spacing, radii outside the tokens, hard-coded colors in component styles, and `IconCircle` sizes outside the icon scale.
- Service worker: `registerType: 'prompt'`, so updates wait for the user (`pwa/updateService.ts`, `UpdateToast.vue`). It is registered only in production builds.

## Deployment
Two targets build from `main`: Firebase Hosting (`.github/workflows/firebase-hosting-merge.yml`; PRs get preview channels) and a Docker/nginx image published to GHCR (`Dockerfile`, `nginx.conf.template`, with `/api` reverse-proxied to `API_UPSTREAM`, default `backend:3100`). The same image works for every deployment, with no build args or secrets.

## Versioning
- The version is `version` in `package.json` (plain `X.Y.Z`), mirrored in `package-lock.json`. Nothing in the app reads it.
- **Bump it with every change to what ships**: `src/`, `public/`, `plugins/`, `index.html`, the Vite config, dependencies. A new feature bumps MINOR (`1.0.0` → `1.1.0`); anything else (a fix, perf, refactor, a dependency update) bumps PATCH (`1.0.0` → `1.0.1`). MAJOR only when the user asks. Docs, tests, CI or CLAUDE.md alone don't bump it.
  - First check `git diff HEAD -- package.json`. If `version` is already changed there but not committed, **don't bump it again**: all uncommitted changes go into one version. The one exception: a feature added on top of an uncommitted PATCH bump turns it into the MINOR one, counted from the committed version (`1.0.0` → `1.0.1` becomes `1.1.0`, not `1.1.1`).
  - Bump with `npm version patch --no-git-tag-version` (or `minor`): it updates `package-lock.json` too and neither commits nor tags. `src/__tests__/version.test.ts` checks that the two files agree.
- `.github/workflows/tag-version.yml` runs on every push to `main`, merged PRs included. Once type-check and tests pass, it tags the pushed commit `v<version>` unless that tag exists, so a push without a bump is a no-op and a failed run is retried by the next push. It then starts `docker-publish.yml` on the tag, which publishes the `X.Y.Z` and `X.Y` images (a tag pushed with `GITHUB_TOKEN` starts no workflow by itself). Don't create version tags yourself.

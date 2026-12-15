# Architecture

TooMoney is an offline-first PWA: Vue 3 (`<script setup>`) and TypeScript, built with Vite, with Pinia for state and [Dexie](https://dexie.org) over IndexedDB for data. The [backend](https://github.com/NetZhizni/TooMoney-backend) is a separate Express and PostgreSQL API. Firebase is used only for Google sign-in.

## Stack

- **Vue 3** with **Vue Router** and **Pinia** (setup stores, one per entity). No UI library: the components in `src/components/common` are hand-built and follow [DESIGN.md](../DESIGN.md).
- **Dexie (IndexedDB)** holds a full local copy of every entity (`src/db/schema.ts`). It isn't a cache: every read and write in the app goes through Dexie, never straight to the network.
- **`src/db/sync/`** is the sync engine, imported as one module through its `index.ts`.
- **vite-plugin-pwa** caches the app shell. The data's offline story is the sync engine, not the service worker. Updates wait for the user to accept them (`src/pwa/updateService.ts`).
- **firebase/auth** only, for Google sign-in, initialized at runtime once a server's config is known (`src/firebase.ts`). There is no Firestore anywhere.
- **ECharts** for the charts, **vue-i18n** for 21 languages (`src/i18n/locales`, one flat file per language, English as the fallback).

## Data flow

- Each entity store (`stores/accounts.ts`, `categories.ts`, `tags.ts`, `transactions.ts`, `budgets.ts`, `templates.ts`, `receipts.ts`) wraps `src/db/useSyncedCollection.ts`: a Dexie `liveQuery` view (reactive, and shared across tabs) plus `put` and `removeLocal`, which write to Dexie and queue the same change in `db.outbox` in one transaction.
- A write never waits on the network. It shows in the UI as soon as Dexie has it, and syncs the next time the sync engine gets to push.
- Every record has a client-generated UUIDv7 id (`src/utils/id.ts`), so a record made offline already has its final id. Every upsert is an idempotent full-record `POST`, deletes are soft on the server (`deletedAt` tombstones), and edits are stamped on the server's clock (`src/db/sync/clock.ts`), so the last edit wins.

## Sync engine

| File | Role |
| --- | --- |
| `outbox.ts` | Pushes the queued writes. |
| `pull.ts` | Pulls what changed since the last cursor (`?since=`), family-wide. |
| `orchestrator.ts` | Decides when: on sign-in, on coming back to the app, on regaining connectivity, shortly after a local change, and on a timer (every 15 s while there's activity, backing off to a minute), only while the app is visible. |
| `issues.ts` | Keeps the changes the server refused (`db.syncIssues`) so the user can see them. |
| `lock.ts` | Keeps two tabs from running the same job. |
| `registry.ts` | Maps Dexie tables to REST paths and mirrors the backend's delete cascades. |

In offline mode every push and pull returns early (`hasConfiguredServer()` in `src/config/serverConfig.ts`).

## Server modes

`stores/server.ts` has three modes:

- **Unconfigured**: the first launch asks for a server (`views/ServerSetupView.vue`).
- **Remote**: the app fetches `GET {url}/api/config/public` for that server's Firebase web config and whether it supports receipt scanning, then signs in with Google against that project. The chosen server and its config are remembered for offline starts.
- **Local**: no server, no Firebase, no network calls except exchange rates. A synthetic single-user profile (`LOCAL_PROFILE` in `stores/auth.ts`) owns the data. Everything except sync, the family and receipt scanning works the same.

Builds carry no per-deployment config, so one static build or Docker image works for anyone. Switching servers (Settings → Server) wipes the device's Dexie data and reloads, after one best-effort push of anything still unsynced: a different server means a different `users` table and usually a different Firebase project, so the device starts over. Export a backup first to keep offline data.

## Startup

A device the profile already uses never waits on the network to start: `startRemoteAuth` in `stores/auth.ts` sets the cached profile and `ready` at once, while Firebase's session check and `GET /auth/me` run in the background and only act if they disagree. Requests made before Firebase restores the session wait for it in `src/api/http.ts`.

`App.vue` handles auth gating (it renders the login and onboarding screens itself and mounts `RouterView` only once signed in), loads every store, and then books due recurring payments on the device (`src/db/recurring.ts`, `src/utils/recurrence.ts`). Templates set to "confirm each payment" wait on the Recurring page instead.

## The family

Each pull asks for the family-wide view, so Dexie holds every member's rows. The `all*` stores (`allAccounts`, `allTemplates`, `allBudgets`, `allReceipts`) read whole tables, for cross-profile transfers and account labels. The profile-scoped stores (accounts, transactions, budgets, receipts) follow "View as" (`stores/viewAs.ts`): yourself, another member (read-only, enforced by `assertWritable()` in `stores/guards.ts`) or everyone. Categories and tags are shared by the family. The trust model is full financial transparency within the family.

`stores/admin.ts` (owner-only, the `/admin` route) is the one place that calls the API directly with no offline path: managing users needs the server's immediate answer.

## Money and currencies

Amounts are stored in their entity's own currency, and no rate or converted amount is ever stored. `toBase()` in `src/composables/useBaseCurrency.ts` converts on read: at the operation's own date for statistics, at today's rate for balances. Rates come from `src/db/exchangeRates.ts`, one USD-pivot snapshot per day, fetched through the server in remote mode and from [currency-api](https://github.com/fawazahmed0/exchange-api) in local mode.

A transaction can carry a second amount (`toAmount` and `toCurrency`): the other side of a cross-currency transfer, or the category's side when the category's currency differs from the account's. Read these through `src/utils/transactionAmounts.ts`.

## Adding a synced entity

Update `SyncableEntity` and add a new Dexie version in `schema.ts` (never edit an existing version), `registry.ts`, a store built on `useSyncedCollection`, the load and reset lists in `App.vue`, and the backup format in `db/backup.ts`. The backend needs the matching table, router and cascade.

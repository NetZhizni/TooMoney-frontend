<script setup lang="ts">
  import { ref, watch, watchEffect } from 'vue'
  import TopHeader from './components/layout/TopHeader.vue'
  import BottomNav from './components/layout/BottomNav.vue'
  import SideNav from './components/layout/SideNav.vue'
  import LoginView from './views/LoginView.vue'
  import ServerSetupView from './views/ServerSetupView.vue'
  import ServerUnreachableView from './views/ServerUnreachableView.vue'
  import OnboardingView from './views/OnboardingView.vue'
  import LanguageOnboardingView from './views/LanguageOnboardingView.vue'
  import BaseCurrencyOnboardingView from './views/BaseCurrencyOnboardingView.vue'
  import UpdateToast from './components/common/UpdateToast.vue'
  import ActionToast from './components/common/ActionToast.vue'
  import SyncIssuesToast from './components/layout/SyncIssuesToast.vue'
  import TransactionFormModal from './components/transactions/TransactionFormModal.vue'
  import ExchangeModal from './components/transactions/ExchangeModal.vue'
  import ReceiptCaptureModal from './components/transactions/ReceiptCaptureModal.vue'
  import ReceiptEditModal from './components/transactions/ReceiptEditModal.vue'
  import ConfirmDialog from './components/common/ConfirmDialog.vue'
  import { seedDefaultsIfEmpty } from './db/seed'
  import { pullEntity } from './db/sync'
  import { hasConfiguredServer } from './config/serverConfig'
  import { hasNoOwnDataYet, markOnboardingDone } from './db/onboarding'
  import { useAuthStore } from './stores/auth'
  import { useServerStore } from './stores/server'
  import { useViewAsStore } from './stores/viewAs'
  import { useProfilesStore } from './stores/profiles'
  import { useAllAccountsStore } from './stores/allAccounts'
  import { useAllTemplatesStore } from './stores/allTemplates'
  import { useAllBudgetsStore } from './stores/allBudgets'
  import { useAllReceiptsStore } from './stores/allReceipts'
  import { useSettingsStore } from './stores/settings'
  import { useAccountsStore } from './stores/accounts'
  import { useCategoriesStore } from './stores/categories'
  import { useTagsStore } from './stores/tags'
  import { useTransactionsStore } from './stores/transactions'
  import { useTemplatesStore } from './stores/templates'
  import { useBudgetsStore } from './stores/budgets'
  import { useReceiptsStore } from './stores/receipts'
  import { usePopupsStore } from './stores/popups'
  import { pageTransitionName } from './composables/usePageTransition'
  import { useTransactionActions } from './composables/useTransactionActions'
  import type { TransactionDuplicatePreset } from './utils/transactionDuplicate'
  import type { ExchangeStart } from './utils/exchange'
  import { t, hasChosenLocale } from './i18n'
  import { hasChosenBaseCurrency } from './utils/baseCurrencyChoice'

  const authStore = useAuthStore()
  const server = useServerStore()
  const viewAs = useViewAsStore()
  const profiles = useProfilesStore()
  const allAccounts = useAllAccountsStore()
  const allTemplates = useAllTemplatesStore()
  const allBudgets = useAllBudgetsStore()
  const allReceipts = useAllReceiptsStore()
  const settings = useSettingsStore()
  const accounts = useAccountsStore()
  const categories = useCategoriesStore()
  const tags = useTagsStore()
  const transactions = useTransactionsStore()
  const templates = useTemplatesStore()
  const budgets = useBudgetsStore()
  const receipts = useReceiptsStore()
  const popups = usePopupsStore()

  // The transaction form and the confirm dialog are reused across every page
  // that can create/edit a transaction or ask "delete this?" (Accounts,
  // Categories, Operations, Search) — mounted once here, permanently, and
  // driven by the popups store instead of a per-page `v-if`, so opening either
  // from any page reuses the same Modal instance and its `<Transition>` plays
  // correctly on every open/close (see Modal.vue's `open` prop). What the
  // form's own buttons do lives in useTransactionActions, shared with the
  // long-press menu on an operation row.
  const transactionActions = useTransactionActions()

  // Deleting from the form: gone at once, with "Undo" in a toast instead of
  // a "delete?" dialog first (see transactions.removeWithUndo).
  function handleTransactionDeleteRequest() {
    const tx = popups.transactionForm.transaction
    if (!tx) return
    popups.closeTransactionForm()
    transactionActions.remove(tx)
  }

  // "Add to receipt" from the transaction form — if it's already part of a
  // receipt (even a "lone" one, 1 transaction — see ReceiptGroupCard.vue),
  // open that one for editing; otherwise start a new one, seeded with this
  // transaction (ReceiptEditModal.vue only actually creates the receipt row
  // once "Save" is pressed).
  function handleAddToReceiptRequest() {
    const tx = popups.transactionForm.transaction
    if (!tx) return
    void transactionActions.afterClose(popups.closeTransactionForm, () => transactionActions.addToReceipt(tx))
  }

  // "Фото чека" веде в той самий ReceiptEditModal, що й "Редагувати чек" (див.
  // popups.ts's receiptEdit) — лише з `scanFile` замість `receiptId`/
  // `seedTransaction`, щоб рахунок/дата/склад операцій виглядали й поводились
  // однаково незалежно від того, звідки чек узявся.
  //
  // `picked` fires from inside a native `paste` event on ReceiptCaptureModal's
  // own contenteditable paste target — closing it and opening ReceiptEditModal
  // in the very same synchronous tick can crash the patcher (observed as
  // "Cannot read properties of null (reading 'emitsOptions')"), see afterClose.
  function handleReceiptPicked(file: File) {
    void transactionActions.afterClose(popups.closeReceiptCapture, () => popups.openReceiptEdit({ scanFile: file }))
  }

  // "Обмін" from the transaction form, on a transfer: a saved one or, with
  // what's been entered of it so far, one still being created. Saved only on
  // the exchange's own "Save".
  function handleToExchangeRequest(start: ExchangeStart) {
    void transactionActions.afterClose(popups.closeTransactionForm, () => popups.openExchange({ start }))
  }

  // "Дублювати" from the transaction form — instead of writing a copy
  // straight to the DB, reopen this same shared form as a fresh, unsaved
  // operation prefilled from the one just closed, so the user can still
  // adjust the date/amount/category/account before it's actually saved (see
  // TransactionFormModal.vue's duplicateRequested). `afterClose` matters
  // here twice over: `transactionForm.open` would otherwise flip
  // false→true within one Vue flush and the modal's own
  // `watch(() => props.open, …)` (which is what rebuilds its form from the
  // new presets) would never see it change.
  function handleDuplicateRequest(preset: TransactionDuplicatePreset) {
    void transactionActions.afterClose(popups.closeTransactionForm, () => popups.openTransactionForm(preset))
  }

  // Starts from the boot-time check, but stays a ref (rather than a plain
  // const) so BaseCurrencyOnboardingView.vue's "back to language" link can
  // reopen this screen later in the same session, and so
  // LanguageOnboardingView's own `confirmed` emit (below) can close it again
  // without a page reload.
  const needsLanguageChoice = ref(!hasChosenLocale())

  // Same pattern, one step later: shown right after the language choice is
  // confirmed, before anything else (ServerSetupView, sign-in, ...) — see
  // BaseCurrencyOnboardingView.vue's own doc comment for what its choice
  // actually feeds into. Stays a ref for the same reason as above:
  // ServerSetupView.vue's own "back" link reopens this screen (see its
  // `@back` below), forming a strictly sequential
  // language -> base currency -> server-setup chain — each step's "back"
  // only ever reopens the ONE immediately before it, never skips one.
  const needsBaseCurrencyChoice = ref(!hasChosenBaseCurrency())

  // Resolves which server (if any) this device is configured for — see
  // stores/server.ts's own doc comment. Drives `server.mode` below, which
  // gates ServerSetupView vs. LoginView vs. the app shell; runs exactly
  // once, since App.vue's root instance only ever mounts once per page load.
  void server.init()

  const dataReady = ref(false)
  // What stopped loading this profile's data (IndexedDB unavailable, storage
  // full, a broken default-category seed) — shown on the splash with a retry
  // instead of "Завантаження…" forever.
  const bootError = ref<string | null>(null)
  // Bumped by every load: one still running for a profile that has since
  // been replaced (the cached profile A booted with, then Firebase restoring
  // account B) mustn't mark B's data ready, show A's onboarding, or book
  // A's recurring operations.
  let bootRun = 0
  // Whether OnboardingView.vue's "start fresh or import a backup?" choice is
  // currently pending for the signed-in profile — see loadForCurrentUser and
  // db/onboarding.ts's hasNoOwnDataYet. `onboardingUid` isn't reactive on
  // purpose: nothing in the template reads it, it's only there to hand
  // handleOnboardingDone the right uid once the choice is made.
  const needsOnboarding = ref(false)
  let onboardingUid: string | null = null

  function resetAllStores() {
    // Deletes still inside their "Undo" window go through now, before the
    // store forgets them. Not awaited: each was queued under the profile that
    // made it (see transactions.removeWithUndo), so it lands in the right
    // queue whoever is signed in next, and its Dexie write starts before any
    // read the reload below makes.
    void transactions.flushRemovals()
    bootRun++
    bootError.value = null
    viewAs.reset()
    settings.reset()
    accounts.reset()
    categories.reset()
    tags.reset()
    transactions.reset()
    templates.reset()
    budgets.reset()
    receipts.reset()
    profiles.reset()
    allAccounts.reset()
    allTemplates.reset()
    allBudgets.reset()
    allReceipts.reset()
    dataReady.value = false
    needsOnboarding.value = false
    onboardingUid = null
  }

  async function proceedLoadingData(uid: string, run: number) {
    await seedDefaultsIfEmpty(uid)
    if (run !== bootRun) return
    await Promise.all([
      settings.load(),
      accounts.load(),
      categories.load(),
      tags.load(),
      transactions.load(),
      templates.load(),
      budgets.load(),
      receipts.load(),
      profiles.load(),
      allAccounts.load(),
      allTemplates.load(),
      allBudgets.load(),
      allReceipts.load(),
    ])
    if (run !== bootRun) return
    dataReady.value = true
    // Not awaited: booking what fell due doesn't hold the app up, and the
    // stores' live queries show what it books as soon as it's written.
    void generateDueRecurring(uid, run)
  }

  // Bounds how long generateDueRecurring waits for the server's templates.
  const FRESH_TEMPLATES_TIMEOUT_MS = 5_000

  /**
   * Books the recurring operations that fell due (see db/recurring.ts). With
   * a server, the family's templates are pulled first, so a schedule another
   * device already moved along isn't booked here again from this device's
   * stale copy (and an edit made there isn't overwritten with it) — for a
   * few seconds at most, so a slow or unreachable server never holds it back.
   * Offline, it books from what's on the device: every device derives the
   * same id for an occurrence, so whatever another one booked too still ends
   * up as one operation (see occurrenceId). Failures are logged, not fatal:
   * the next run (the app coming back into view) picks the occurrences up.
   */
  async function generateDueRecurring(uid: string, run: number) {
    try {
      if (hasConfiguredServer() && navigator.onLine) {
        await Promise.race([
          pullEntity('recurringTemplates', { scope: 'all' }).catch((error) => console.warn('[recurring] template pull failed, booking from the device copy', error)),
          new Promise((resolve) => setTimeout(resolve, FRESH_TEMPLATES_TIMEOUT_MS)),
        ])
      }
      if (run !== bootRun || authStore.uid !== uid) return
      await templates.runDueGeneration()
    } catch (error) {
      console.error('[recurring] booking due occurrences failed', error)
    }
  }

  // An installed PWA can stay open for days: what falls due meanwhile is
  // booked when it comes back into view, not only on a fresh start.
  document.addEventListener('visibilitychange', () => {
    const uid = authStore.uid
    if (document.visibilityState === 'visible' && dataReady.value && uid) void generateDueRecurring(uid, bootRun)
    // Leaving the app (switching away, locking the phone) closes the "Undo"
    // window: the OS may kill a hidden PWA before its timer runs, and then
    // the delete would never happen.
    if (document.visibilityState === 'hidden') void transactions.flushRemovals()
  })
  window.addEventListener('pagehide', () => void transactions.flushRemovals())

  /**
   * Gates on hasNoOwnDataYet() before ever seeding/loading anything — see its
   * own doc comment for exactly when that's true and why it's safe even when
   * wrong. When it is, this returns early and waits for handleOnboardingDone
   * (OnboardingView.vue's `@done`) instead of proceeding straight to
   * proceedLoadingData like every other login does.
   */
  async function loadForCurrentUser(uid: string) {
    const run = ++bootRun
    dataReady.value = false
    bootError.value = null
    try {
      if (await hasNoOwnDataYet(uid)) {
        if (run !== bootRun) return
        onboardingUid = uid
        needsOnboarding.value = true
        return
      }
      if (run !== bootRun) return
      await proceedLoadingData(uid, run)
    } catch (error) {
      console.error('[boot] loading the profile’s data failed', error)
      if (run === bootRun) bootError.value = (error as Error)?.message || String(error)
    }
  }

  async function handleOnboardingDone() {
    needsOnboarding.value = false
    const uid = onboardingUid
    onboardingUid = null
    if (!uid) return
    const run = ++bootRun
    bootError.value = null
    try {
      await markOnboardingDone(uid)
      if (run !== bootRun) return
      await proceedLoadingData(uid, run)
    } catch (error) {
      console.error('[boot] loading the profile’s data failed', error)
      if (run === bootRun) bootError.value = (error as Error)?.message || String(error)
    }
  }

  /** The splash's "Спробувати ще" after a failed load: everything from scratch, as on sign-in. */
  function retryBoot() {
    const uid = authStore.profile?.uid
    resetAllStores()
    if (authStore.ready && uid) void loadForCurrentUser(uid)
  }

  // Re-runs whenever auth resolves or the signed-in profile changes (sign-in,
  // sign-out, or switching Google accounts) — always resetting listeners first
  // so no stale data from a previous profile leaks into the new one. Keyed off
  // `authStore.profile` (not the raw Firebase user) on purpose: Firebase Auth
  // resolves before GET /api/auth/me has confirmed this email is provisioned
  // in `users` — starting data loads that early would race that check (and,
  // for a not-yet-provisioned email, never resolve `profile` at all). The
  // one exception is a device this profile already uses: there `profile` is
  // set from its cache before either has answered (see stores/auth.ts's
  // startRemoteAuth), and their answers only reach this watch when they
  // disagree with it.
  //
  // Two sources rather than one getter returning `[ready, uid]`: that getter
  // builds a new array on every run, which a watch always counts as a
  // change, so merely refreshing the profile object (/api/auth/me answering
  // with the same uid) would reset every store and remount the current page.
  // Each source here is compared on its own value.
  watch(
    [() => authStore.ready, () => authStore.profile?.uid ?? null],
    ([ready, uid]) => {
      resetAllStores()
      if (ready && uid) void loadForCurrentUser(uid)
    },
    { immediate: true },
  )

  watchEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      settings.theme === 'system' ? '' : settings.theme,
    )
  })

  // Dexie's liveQuery only re-runs a store's query function on a matching
  // IndexedDB write — switching who we're "viewing as" changes no data, so
  // without this the 3 profile-scoped stores would keep showing whichever
  // owner's rows they last queried. Re-subscribing (via `.load()`) re-executes
  // each query function against the new viewAs.effectiveUid/mode right away.
  // `categories` is excluded on purpose: it's a shared family resource now
  // (see stores/categories.ts), not owner-scoped, so viewAs never changes it.
  watch(
    () => `${viewAs.mode}:${viewAs.effectiveUid ?? ''}`,
    () => {
      if (!dataReady.value) return
      Promise.all([accounts.load(), transactions.load(), budgets.load(), receipts.load()]).catch((error) =>
        console.error('[view-as] reloading the profile-scoped stores failed', error),
      )
    },
  )
</script>

<template>
  <LanguageOnboardingView v-if="needsLanguageChoice" @confirmed="needsLanguageChoice = false" />
  <BaseCurrencyOnboardingView
    v-else-if="needsBaseCurrencyChoice"
    @confirmed="needsBaseCurrencyChoice = false"
    @back-to-language="needsLanguageChoice = true"
  />
  <div
    v-else-if="server.initializing"
    class="boot-splash"
  >
    {{ t('common.loading') }}
  </div>
  <ServerUnreachableView v-else-if="server.mode === 'unconfigured' && server.unreachableUrl" />
  <ServerSetupView v-else-if="server.mode === 'unconfigured'" @back="needsBaseCurrencyChoice = true" />
  <div
    v-else-if="!authStore.ready"
    class="boot-splash"
  >
    {{ t('common.loading') }}
  </div>
  <LoginView v-else-if="!authStore.profile" />
  <OnboardingView v-else-if="needsOnboarding" @done="handleOnboardingDone" />
  <div
    class="app-shell"
    v-else-if="dataReady"
  >
    <SideNav class="side-nav-slot" />
    <div class="main-column">
      <TopHeader />
      <main class="app-content">
        <RouterView v-slot="{ Component, route: matchedRoute }">
          <Transition :name="pageTransitionName">
            <component :is="Component" :key="matchedRoute.name ?? matchedRoute.path" />
          </Transition>
        </RouterView>
      </main>
      <BottomNav class="bottom-nav-slot" />
    </div>
  </div>
  <div
    v-else-if="bootError"
    class="boot-splash boot-error"
    role="alert"
  >
    <p>{{ t('common.bootFailed') }}</p>
    <p class="hint">{{ bootError }}</p>
    <button type="button" class="btn btn-primary" @click="retryBoot">{{ t('common.retry') }}</button>
  </div>
  <div
    v-else
    class="boot-splash"
  >
    {{ t('common.loading') }}
  </div>
  <div class="toast-stack">
    <UpdateToast />
    <ActionToast />
  </div>
  <SyncIssuesToast />

  <TransactionFormModal
    :open="popups.transactionForm.open"
    :transaction="popups.transactionForm.transaction"
    :preset-account-id="popups.transactionForm.presetAccountId"
    :preset-to-account-id="popups.transactionForm.presetToAccountId"
    :preset-category-id="popups.transactionForm.presetCategoryId"
    :preset-amount="popups.transactionForm.presetAmount"
    :preset-to-amount="popups.transactionForm.presetToAmount"
    :preset-to-currency="popups.transactionForm.presetToCurrency"
    :preset-note="popups.transactionForm.presetNote"
    :preset-type="popups.transactionForm.presetType"
    :preset-date="popups.transactionForm.presetDate"
    :preset-tag-ids="popups.transactionForm.presetTagIds"
    :preset-receipt-id="popups.transactionForm.presetReceiptId"
    :occurrence="popups.transactionForm.occurrence"
    @close="popups.closeTransactionForm()"
    @saved="popups.closeTransactionForm()"
    @duplicate-requested="handleDuplicateRequest"
    @deleted="handleTransactionDeleteRequest"
    @add-to-receipt="handleAddToReceiptRequest"
    @to-exchange="handleToExchangeRequest"
  />

  <ReceiptCaptureModal
    :open="popups.receiptCapture.open"
    :source="popups.receiptCapture.source"
    :nothing-to-paste="popups.receiptCapture.nothingToPaste"
    @close="popups.closeReceiptCapture()"
    @picked="handleReceiptPicked"
  />

  <ReceiptEditModal
    :open="popups.receiptEdit.open"
    :receipt-id="popups.receiptEdit.receiptId"
    :seed-transaction="popups.receiptEdit.seedTransaction"
    :scan-file="popups.receiptEdit.scanFile"
    @close="popups.closeReceiptEdit()"
  />

  <ExchangeModal
    :open="popups.exchange.open"
    :receipt-id="popups.exchange.receiptId"
    :start="popups.exchange.start"
    @close="popups.closeExchange()"
  />

  <ConfirmDialog
    :open="popups.confirm.open"
    :title="popups.confirm.title"
    :message="popups.confirm.message"
    :confirm-label="popups.confirm.confirmLabel"
    :danger="popups.confirm.danger"
    :secondary-label="popups.confirm.secondaryLabel"
    :hide-confirm="!popups.confirm.onConfirm"
    :busy="popups.confirm.busy"
    :error="popups.confirm.error"
    @close="popups.dismissConfirm()"
    @confirm="popups.runConfirm()"
    @secondary="popups.confirm.onSecondary?.()"
  />
</template>

<style lang="scss" scoped>
  .app-shell {
    display: flex;
    @include viewportHeight('height');
    @include viewportHeight('min-height');
    overflow: hidden;
    background: var(--page-bg);
  }

  .main-column {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-rows: auto 1fr auto;
    @include viewportHeight('height');
    @include viewportHeight('min-height');
    overflow: hidden;
  }

  .app-content {
    position: relative; // lets the leaving/entering pages below overlap instead of stacking
    display: grid;
    grid-template-rows: 1fr;
    height: 100%;
    justify-content: stretch;

    // Clip, don't scroll: the forward/back page transition and
    // PeriodPageView.vue's own period-swipe slide both translate their
    // content by ±100% (see the .page-forward-*/.page-back-* rules below),
    // which briefly extends past this container's bounds. `overflow(x)`
    // (overflow-x: auto) let Android treat that as real scrollable content
    // mid-animation — it would show a scrollbar and accept a touch-scroll
    // gesture during the slide. `overflow(none)` still clips the same
    // overflow, just without making it interactively scrollable.
    @include overflow(none);
    overscroll-behavior: contain;
  }

  // Page-to-page slide, played whenever the route changes (see App.vue's
  // <RouterView> above and usePageTransition.ts for the forward/back pick).
  // Same timing as PeriodPageView.vue's own slide (--dur-fast out on
  // --ease-exit, --dur-base in) for the same "quick out, slightly slower in" feel.
  //
  // Axis matches whichever nav is on screen: BottomNav's tabs run left→right
  // (below the `laptop()` breakpoint), SideNav's run top→bottom (above it) —
  // the desktop/vertical rules are the default below, the mobile/horizontal
  // ones override inside the `laptop()` block so they win at that width.
  .page-forward-enter-active,
  .page-back-enter-active {
    position: absolute;
    inset: 0;
    @include transition((transform, opacity), var(--dur-base));
  }
  .page-forward-leave-active,
  .page-back-leave-active {
    position: absolute;
    inset: 0;
    @include transition((transform, opacity), var(--dur-fast), var(--ease-exit));
  }

  // Desktop/laptop (SideNav, vertical tab order) — slide up/down.
  .page-forward-enter-from {
    opacity: 0;
    transform: translateY(16px);
  }
  .page-forward-leave-to {
    opacity: 0;
    transform: translateY(-16px);
  }
  .page-back-enter-from {
    opacity: 0;
    transform: translateY(-16px);
  }
  .page-back-leave-to {
    opacity: 0;
    transform: translateY(16px);
  }

  // Mobile/touch (BottomNav, horizontal tab order) — slide left/right instead.
  @include laptop() {
    .page-forward-enter-from {
      transform: translateX(100%);
    }
    .page-forward-leave-to {
      transform: translateX(-100%);
    }
    .page-back-enter-from {
      transform: translateX(-100%);
    }
    .page-back-leave-to {
      transform: translateX(100%);
    }
  }

  .side-nav-slot {
    display: flex;
  }

  .bottom-nav-slot {
    display: none;
  }

  .boot-splash {
    display: flex;
    align-items: center;
    // See ServerSetupView.vue's .setup-shell for why `safe` matters here too.
    align-items: safe center;
    justify-content: center;
    @include viewportHeight('height');
    @include viewportHeight('min-height');
    @include overflow(y);
    color: var(--text-muted);
    text-align: center;
    padding: 24px;
  }

  .boot-error {
    flex-direction: column;
    gap: 12px;
    color: var(--text);

    p {
      margin: 0;
    }
  }

  @include laptop() {
    .side-nav-slot {
      display: none;
    }
    .bottom-nav-slot {
      display: flex;
    }
  }
</style>

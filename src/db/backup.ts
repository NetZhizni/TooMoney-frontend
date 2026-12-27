import { db, type UserDirectoryEntry } from './schema'
import { atomically, deleteAndQueue, pullEntity, putAndQueue } from './sync'
import { downloadFile } from '../utils/download'
import { newId } from '../utils/id'
import { isValidAmount } from '../utils/money'
import { isCrossProfileTransfer } from '../utils/transferAnalytics'
import { monthKeyFromTimestamp } from '../utils/budget'
import http from '../api/http'
import { useCategoriesStore } from '../stores/categories'
import { useTagsStore } from '../stores/tags'
import { useTemplatesStore } from '../stores/templates'
import { useSettingsStore } from '../stores/settings'
import { useAuthStore } from '../stores/auth'
import { useViewAsStore } from '../stores/viewAs'
import type { Account, Budget, Category, Receipt, RecurringTemplate, Tag, Transaction, UserRole } from '../types/models'
import { t } from '../i18n'

export interface BackupPayload {
  version: 1
  exportedAt: number
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  templates: RecurringTemplate[]
  budgets: Budget[]
  // Optional only for backward compatibility with a file exported before
  // this field existed — applyBackup() treats a missing one as `[]`, same
  // as it always was for those older files. Every new export always
  // includes it (see exportData()/extractPersonalSlice()).
  receipts?: Receipt[]
  // Same backward-compat treatment as `receipts` above — a file exported
  // before Tag existed has none. Unlike accounts/transactions/etc., tags are
  // the shared family resource (see stores/tags.ts): applyBackup() never
  // deletes them, only reconciles by name against what the family already
  // has, same as categories.
  tags?: Tag[]
  // Cached exchange rates — only in files exported before rates moved to
  // their own per-day snapshot cache (see db/exchangeRates.ts); never read
  // back on import, since any device can re-download them.
  exchangeRates?: unknown[]
  // Absent when this payload was extracted from a FamilyBackupPayload (see
  // extractPersonalSlice) — a family export has no per-member settings to
  // carry (base currency/theme are per-device preferences, never synced
  // family-wide — see stores/settings.ts). applyBackup() just leaves the
  // current profile's own settings untouched when this is missing.
  settings?: { baseCurrency: string; theme: string }
}

/** One row of the family member directory as exportFamilyBackup() sees it — includes email/role, unlike the client-facing UserDirectoryEntry (see db/schema.ts), because only the owner-only admin API exposes those. */
export interface FamilyBackupUser {
  id: string
  email: string
  displayName: string
  role: UserRole
  isActive: boolean
}

/**
 * Owner-only, whole-family equivalent of BackupPayload — every member's
 * accounts/transactions/recurring templates/budgets/receipts, plus the
 * shared categories and the member directory (see FamilyBackupUser). See
 * exportFamilyBackup()'s own doc comment for how this is meant to be used:
 * restoreFamilyBackup() below for the owner restoring everyone at once, or
 * mergeBackupFile()/extractPersonalSlice() for one member pulling just
 * their own slice back out of it.
 */
export interface FamilyBackupPayload {
  version: 'family-1'
  exportedAt: number
  users: FamilyBackupUser[]
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  templates: RecurringTemplate[]
  budgets: Budget[]
  receipts: Receipt[]
  tags: Tag[]
  exchangeRates?: unknown[] // older files only — see BackupPayload's own
}

/**
 * Cross-profile transfers can't be faithfully restored on import — the
 * counterparty's account (and, for one someone sent YOU, their whole
 * profile) never appears anywhere else in a PERSONAL export, so
 * `toAccountId`/`accountId` would just dangle after a round trip (see
 * applyBackup()'s doc comment). Rather than dropping them, each one is
 * folded into a self-contained expense (you sent it) or income (you
 * received it) against a synthetic category — named after the other person
 * and their card, and carrying that card's icon/color — so both the money
 * movement and who it was with survive the export/import round trip without
 * needing any reference outside this profile's own data. `ownedTransactions`
 * may contain ordinary rows too (only actual cross-profile transfers in it
 * are touched); `incomingTransfers` is transfers-only, sent by someone else,
 * with this profile as the counterparty.
 *
 * Pure/synchronous core, shared by two entry points below that differ only
 * in WHERE the counterparty accounts/names come from: `synthesizeTransfer-
 * Categories` (this device's own Dexie, already family-wide — see
 * exportData()) vs. `synthesizeTransferCategoriesFromFamilyBackup` (a
 * FamilyBackupPayload's own arrays, since a fresh device restoring from one
 * has no Dexie data yet to look the counterparty up in — see
 * extractPersonalSlice()).
 */
function synthesizeTransferCategoriesCore(
  uid: string,
  ownedTransactions: Transaction[],
  incomingTransfers: Transaction[],
  accountsById: Map<string, Account>,
  nameByUid: Map<string, string>,
): { transactions: Transaction[]; extraCategories: Category[] } {
  const extraCategories: Category[] = []
  const categoryByKey = new Map<string, Category>()
  function categoryFor(kind: 'income' | 'expense', counterparty: Account, currency: string): Category {
    const key = `${kind}:${counterparty.id}`
    const existing = categoryByKey.get(key)
    if (existing) return existing
    const category: Category = {
      id: newId(),
      ownerId: uid,
      name: `${nameByUid.get(counterparty.ownerId) ?? '?'} · ${counterparty.name}`,
      kind,
      icon: counterparty.icon,
      color: counterparty.color,
      parentId: null,
      archived: false,
      order: 0,
      createdAt: Date.now(),
      currency,
    }
    categoryByKey.set(key, category)
    extraCategories.push(category)
    return category
  }

  const transactions: Transaction[] = []

  for (const tx of ownedTransactions) {
    const counterparty = isCrossProfileTransfer(tx) && tx.toAccountId ? accountsById.get(tx.toAccountId) : undefined
    if (!counterparty) {
      transactions.push(tx)
      continue
    }
    const category = categoryFor('expense', counterparty, tx.currency)
    transactions.push({
      ...tx,
      participantIds: [uid],
      type: 'expense',
      categoryId: category.id,
      subcategoryId: null,
      toAccountId: undefined,
      toAmount: undefined,
      toCurrency: undefined,
      templateId: undefined,
    })
  }

  for (const tx of incomingTransfers) {
    const myAccount = tx.toAccountId ? accountsById.get(tx.toAccountId) : undefined
    const counterparty = accountsById.get(tx.accountId)
    // Can't reconstruct without both sides (e.g. this device's local cache
    // is stale and one side was since deleted) — drop rather than half-export it.
    if (!myAccount || !counterparty) continue
    const category = categoryFor('income', counterparty, myAccount.currency)
    transactions.push({
      ...tx,
      ownerId: uid,
      participantIds: [uid],
      type: 'income',
      accountId: myAccount.id,
      amount: tx.toAmount ?? tx.amount,
      currency: myAccount.currency,
      categoryId: category.id,
      subcategoryId: null,
      toAccountId: undefined,
      toAmount: undefined,
      toCurrency: undefined,
      templateId: undefined,
    })
  }

  return { transactions, extraCategories }
}

/** synthesizeTransferCategoriesCore, looking counterparty accounts/names up in this device's own (already family-wide) Dexie tables — see exportData(). */
async function synthesizeTransferCategories(
  uid: string,
  ownedTransactions: Transaction[],
  incomingTransfers: Transaction[],
): Promise<{ transactions: Transaction[]; extraCategories: Category[] }> {
  const relevantAccountIds = new Set<string>()
  for (const tx of ownedTransactions) if (isCrossProfileTransfer(tx) && tx.toAccountId) relevantAccountIds.add(tx.toAccountId)
  for (const tx of incomingTransfers) {
    relevantAccountIds.add(tx.accountId)
    if (tx.toAccountId) relevantAccountIds.add(tx.toAccountId)
  }
  const accountRows = await db.accounts.bulkGet([...relevantAccountIds])
  const accountsById = new Map(accountRows.filter((a): a is Account => !!a).map((a) => [a.id, a]))
  const ownerIds = [...new Set([...accountsById.values()].map((a) => a.ownerId))]
  const userRows = await db.users.bulkGet(ownerIds)
  const nameByUid = new Map(userRows.filter((u): u is UserDirectoryEntry => !!u).map((u) => [u.id, u.displayName]))
  return synthesizeTransferCategoriesCore(uid, ownedTransactions, incomingTransfers, accountsById, nameByUid)
}

/** synthesizeTransferCategoriesCore, looking counterparty accounts/names up in a FamilyBackupPayload's own arrays instead of Dexie — see extractPersonalSlice(). */
function synthesizeTransferCategoriesFromFamilyBackup(
  uid: string,
  ownedTransactions: Transaction[],
  incomingTransfers: Transaction[],
  family: FamilyBackupPayload,
): { transactions: Transaction[]; extraCategories: Category[] } {
  const accountsById = new Map(family.accounts.map((a) => [a.id, a]))
  const nameByUid = new Map(family.users.map((u) => [u.id, u.displayName]))
  return synthesizeTransferCategoriesCore(uid, ownedTransactions, incomingTransfers, accountsById, nameByUid)
}

/**
 * Exports exactly the signed-in profile's own data — read straight from
 * Dexie by `ownerId`, NOT from the live Pinia stores. accounts/transactions/
 * budgets/receipts re-query filtered by whatever "Переглянути як"
 * (stores/viewAs.ts) currently points at, and transactions additionally
 * surface any cross-profile transfer you're merely a participant in —
 * reading `.all` here would let either one silently pull another family
 * member's data into your backup file. Categories and tags are the two
 * deliberately shared, family-wide resources, so they're read from their
 * stores as-is; recurring templates are always queried by the real signed-in uid
 * regardless of viewAs, so that store is safe to read directly too.
 *
 * Cross-profile transfers (sent by this profile, or received from someone
 * else) are folded into synthetic income/expense categories rather than
 * exported as `type: 'transfer'` — see synthesizeTransferCategories()'s doc
 * comment for why. Receipts don't need any of that: unlike a transaction, a
 * receipt has exactly one owner and no cross-profile participation, so a
 * plain `ownerId` filter is enough.
 */
export async function exportData(): Promise<BackupPayload> {
  const authStore = useAuthStore()
  const uid = authStore.uid
  if (!uid) throw new Error(t('sync.mustSignIn'))

  const categories = useCategoriesStore()
  const tags = useTagsStore()
  const templates = useTemplatesStore()
  const settings = useSettingsStore()

  const [accountRows, ownedTransactions, incomingTransfers, budgetRows, receiptRows] = await Promise.all([
    db.accounts.where('ownerId').equals(uid).toArray(),
    // No `ownerId` index on transactions (see db/schema.ts) — only
    // `*participantIds`, which is exactly the field we must NOT filter by
    // here (see the doc comment above), so a full-table scan it is.
    db.transactions.filter((tx) => tx.ownerId === uid).toArray(),
    db.transactions.where('participantIds').equals(uid).and((tx) => tx.ownerId !== uid && tx.type === 'transfer').toArray(),
    db.budgets.where('ownerId').equals(uid).toArray(),
    db.receipts.where('ownerId').equals(uid).toArray(),
  ])
  const { transactions: transactionRows, extraCategories } = await synthesizeTransferCategories(uid, ownedTransactions, incomingTransfers)

  return {
    version: 1,
    exportedAt: Date.now(),
    accounts: accountRows,
    categories: [...categories.all, ...extraCategories],
    transactions: transactionRows,
    templates: templates.all,
    budgets: budgetRows,
    receipts: receiptRows,
    tags: tags.all,
    settings: { baseCurrency: settings.baseCurrency, theme: settings.theme },
  }
}

export function downloadBackup(payload: BackupPayload): void {
  const stamp = new Date(payload.exportedAt).toISOString().slice(0, 10)
  downloadFile(JSON.stringify(payload, null, 2), `toomoney-backup-${stamp}.json`, 'application/json')
}

export function downloadFamilyBackup(payload: FamilyBackupPayload): void {
  const stamp = new Date(payload.exportedAt).toISOString().slice(0, 10)
  downloadFile(JSON.stringify(payload, null, 2), `toomoney-family-backup-${stamp}.json`, 'application/json')
}

/**
 * Owner-only export of literally everyone's data — every family member's
 * accounts/transactions/recurring templates/budgets/receipts, plus the
 * shared categories/tags and the member directory (with email/role, fetched
 * directly via the admin API rather than through stores/admin.ts's own
 * load() — that one swallows failures into a `.error` ref instead of
 * throwing, which would silently ship a backup with an empty `users` list
 * on a hiccup instead of failing loudly). Reading the rest straight from
 * Dexie's synced tables works because of this app's trust model (see
 * db/sync/pull.ts's own doc comment): every "own" store's data is really just a
 * client-side filter over these same family-wide tables. A fresh
 * family-wide pull of each one runs first (best-effort — offline just means
 * "backup from whatever's cached", same as any other best-effort pull in
 * this app) so the export reflects the latest server state rather than only
 * whatever this device's cache happened to have.
 *
 * This file can come back in one of two ways: the owner restores it whole,
 * in one shot, onto a fresh server via restoreFamilyBackup() below (backed
 * by the admin-only POST /api/admin/restore —
 * backend/src/services/internal/admin/restoreFamilyBackup.js — the one
 * endpoint allowed to attribute records to someone other than whoever's
 * actually signed in, unlike every normal per-record endpoint); or each
 * family member instead pulls just their own slice back out of it after
 * signing in themselves, via mergeBackupFile()/extractPersonalSlice() below
 * — e.g. to top up an already-active family instead of restoring onto an
 * empty one. See views/OnboardingView.vue for both, offered side by side.
 */
export async function exportFamilyBackup(): Promise<FamilyBackupPayload> {
  const authStore = useAuthStore()
  if (!authStore.isOwner) throw new Error(t('errors.ownerOnly'))

  await Promise.allSettled(
    (['accounts', 'categories', 'transactions', 'recurringTemplates', 'budgets', 'receipts', 'tags'] as const).map((entity) =>
      pullEntity(entity, { scope: 'all' }),
    ),
  )

  const [usersResponse, accounts, categories, transactions, templates, budgets, receipts, tags] = await Promise.all([
    http.get<FamilyBackupUser[]>('/admin/users'),
    db.accounts.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.recurringTemplates.toArray(),
    db.budgets.toArray(),
    db.receipts.toArray(),
    db.tags.toArray(),
  ])

  return {
    version: 'family-1',
    exportedAt: Date.now(),
    users: usersResponse.data.map((u) => ({ id: u.id, email: u.email, displayName: u.displayName, role: u.role, isActive: u.isActive })),
    accounts,
    categories,
    transactions,
    templates,
    budgets,
    receipts,
    tags,
  }
}

export function isFamilyBackup(payload: unknown): payload is FamilyBackupPayload {
  return !!payload && typeof payload === 'object' && (payload as { version?: unknown }).version === 'family-1'
}

/**
 * Case-insensitive email match — the only reliable link between a
 * FamilyBackupPayload's user rows and whoever's importing on the new
 * server: ids are always freshly minted per backend (see
 * backend/src/middleware/auth.js's bootstrap/pre-provision paths), so the
 * old id alone means nothing on a different server.
 */
function matchFamilyBackupUser(family: FamilyBackupPayload, email: string): FamilyBackupUser | undefined {
  const target = email.trim().toLowerCase()
  return family.users.find((u) => u.email.trim().toLowerCase() === target)
}

/**
 * Turns one member's slice of a FamilyBackupPayload into an ordinary
 * BackupPayload, so it can flow through the exact same applyBackup()
 * pipeline mergeData() already uses for a personal export — see
 * mergeBackupFile()'s doc comment for the full story. `oldOwnerId` is this
 * member's id in the OLD family (see matchFamilyBackupUser). Everything not
 * owned by them is dropped except categories and tags (shared, kept in full
 * — the existing reconciliation in applyBackup() converges every member's
 * import of the same file onto one shared set regardless of import order) and any
 * cross-profile transfer they were the receiving end of, folded into a
 * synthetic category exactly like exportData() would — the sending side's
 * account belongs to a profile this single member's import has no way to
 * recreate here (see FamilyBackupUser's own doc comment on why).
 */
function extractPersonalSlice(family: FamilyBackupPayload, oldOwnerId: string): BackupPayload {
  const ownedTransactions = family.transactions.filter((tx) => tx.ownerId === oldOwnerId)
  const incomingTransfers = family.transactions.filter(
    (tx) => tx.type === 'transfer' && tx.ownerId !== oldOwnerId && tx.participantIds.includes(oldOwnerId),
  )
  const { transactions, extraCategories } = synthesizeTransferCategoriesFromFamilyBackup(
    oldOwnerId,
    ownedTransactions,
    incomingTransfers,
    family,
  )

  return {
    version: 1,
    exportedAt: family.exportedAt,
    accounts: family.accounts.filter((a) => a.ownerId === oldOwnerId),
    // By `order`, as a personal export has them: the family's file has them by id, and they're numbered anew on import.
    categories: [...[...family.categories].sort((a, b) => a.order - b.order), ...extraCategories],
    transactions,
    templates: family.templates.filter((tpl) => tpl.ownerId === oldOwnerId),
    budgets: family.budgets.filter((b) => b.ownerId === oldOwnerId),
    receipts: family.receipts.filter((r) => r.ownerId === oldOwnerId),
    tags: family.tags,
  }
}

/**
 * Merges either backup shape into whoever's currently signed in — the
 * shared entry point for SettingsModal's "Приєднати дані з файлу" and
 * views/OnboardingView.vue's own-data import step, so both accept a
 * personal export (from exportData()) AND a whole-family one (from
 * exportFamilyBackup()): a family-wide file only ever contributes what
 * belonged to the CURRENT profile's own email in the old family (see
 * extractPersonalSlice) — this particular entry point never touches anyone
 * else's data. For the owner restoring EVERYONE at once instead, see
 * restoreFamilyBackup() below. Throws `sync.familyBackupEmailNotFound` if
 * this profile's email isn't in the file at all (wrong file, or a genuinely
 * new member with no history to bring along).
 */
export async function mergeBackupFile(payload: unknown): Promise<void> {
  if (isFamilyBackup(payload)) {
    const email = useAuthStore().profile?.email
    if (!email) throw new Error(t('sync.mustSignIn'))
    validateFamilyBackup(payload)
    const match = matchFamilyBackupUser(payload, email)
    if (!match) throw new Error(t('sync.familyBackupEmailNotFound'))
    await mergeData(extractPersonalSlice(payload, match.id))
    return
  }
  await mergeData(payload as BackupPayload)
}

/** Summary counts POST /api/admin/restore returns — see restoreFamilyBackup()'s own doc comment. */
export interface FamilyRestoreSummary {
  usersCreated: number
  accounts: number
  categories: number
  templates: number
  transactions: number
  budgets: number
  receipts: number
  tags: number
}

/**
 * Owner-only, one-shot "restore literally everyone" — the counterpart to
 * exportFamilyBackup(), backed by the admin-only
 * backend/src/services/internal/admin/restoreFamilyBackup.js, the one
 * endpoint allowed to write records under someone OTHER than whoever's
 * actually signed in. Recreates every member's accounts/categories/
 * transactions/templates/budgets/receipts in a single request, provisioning
 * (by email, via the same mechanism as POST /api/admin/users) any member
 * who doesn't exist on this server yet — so it's meant for restoring onto a
 * genuinely fresh/empty family (see views/OnboardingView.vue's owner-only
 * option), not for topping up an already-active one, where mergeBackupFile()
 * (each member restoring their own slice) is the right tool instead. Ids
 * are preserved as-is server-side, so this device still needs a fresh pull
 * afterwards (see db/sync/orchestrator.ts's fullSync) to actually see any of it locally —
 * every call site does that itself right after this resolves.
 */
export async function restoreFamilyBackup(payload: FamilyBackupPayload): Promise<FamilyRestoreSummary> {
  // No time limit: the whole family's history goes up and is written in one
  // request, which on a big family and a slow uplink can take minutes.
  const { data } = await http.post<FamilyRestoreSummary>('/admin/restore', payload, { timeout: 0 })
  return data
}

/** The `ownerId` shared by the most rows — in practice, whoever actually ran the export. */
function dominantOwnerId(rows: { ownerId: string }[]): string | undefined {
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.ownerId, (counts.get(r.ownerId) ?? 0) + 1)
  let dominant: string | undefined
  let best = 0
  for (const [id, count] of counts) {
    if (count > best) {
      best = count
      dominant = id
    }
  }
  return dominant
}

// ---------- Checking a file before anything is touched ----------
//
// A backup is read whole and checked whole before the first write: a file
// that's been cut short, edited by hand or written by another app version
// (no `transactions` list, an amount saved as text, a currency "XX") is
// refused as it stands. Taken further, it would fail partway through — and
// a restore that replaces has by then already deleted this profile's data,
// on the server and every family device too — or it would land, and one bad
// amount or currency code would then break every list it's shown in.

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isOptionalId = (v: unknown) => v == null || isId(v)
const isText = (v: unknown): v is string => typeof v === 'string'
const isOptionalText = (v: unknown) => v == null || isText(v)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isOptionalTime = (v: unknown) => v == null || isTime(v)
/** Any amount the server can keep, negative included (an initial balance on a card in debt). */
const isAmount = (v: unknown): v is number => typeof v === 'number' && isValidAmount(v)
const isNonNegativeAmount = (v: unknown) => isAmount(v) && v >= 0
const isOptionalNonNegativeAmount = (v: unknown) => v == null || isNonNegativeAmount(v)
/** An ISO 4217-shaped code: what formatMoney can render. */
const isCurrency = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v)
const isOptionalCurrency = (v: unknown) => v == null || isCurrency(v)
const isOptionalIdList = (v: unknown) => v == null || (Array.isArray(v) && v.every(isId))
const TRANSACTION_TYPES = new Set(['expense', 'income', 'transfer'])
const FREQUENCIES = new Set(['daily', 'weekly', 'monthly', 'yearly'])
const THEMES = new Set(['system', 'light', 'dark'])

function isValidAccount(a: unknown): boolean {
  return isRecord(a) && isId(a.id) && isId(a.ownerId) && isText(a.name) && isCurrency(a.currency) && isAmount(a.initialBalance)
}

function isValidCategory(c: unknown): boolean {
  return (
    isRecord(c) && isId(c.id) && isText(c.name) && (c.kind === 'expense' || c.kind === 'income') && isOptionalId(c.parentId) && isOptionalCurrency(c.currency)
  )
}

function isValidTag(tg: unknown): boolean {
  return isRecord(tg) && isId(tg.id) && isText(tg.name) && isOptionalText(tg.color)
}

function isValidTransaction(tx: unknown): boolean {
  return (
    isRecord(tx) &&
    isId(tx.id) &&
    isId(tx.ownerId) &&
    TRANSACTION_TYPES.has(tx.type as string) &&
    isTime(tx.date) &&
    isId(tx.accountId) &&
    isOptionalId(tx.toAccountId) &&
    isOptionalId(tx.categoryId) &&
    isOptionalId(tx.subcategoryId) &&
    // Signed allowed: utils/transactionAmounts.ts reads either side by its
    // absolute value, which older rows rely on.
    isAmount(tx.amount) &&
    isCurrency(tx.currency) &&
    (tx.toAmount == null || isAmount(tx.toAmount)) &&
    isOptionalCurrency(tx.toCurrency) &&
    isOptionalText(tx.note) &&
    isOptionalIdList(tx.tagIds)
  )
}

function isValidTemplate(r: unknown): boolean {
  return (
    isRecord(r) &&
    isId(r.id) &&
    isId(r.ownerId) &&
    TRANSACTION_TYPES.has(r.type as string) &&
    isId(r.accountId) &&
    isOptionalId(r.toAccountId) &&
    isOptionalId(r.categoryId) &&
    isOptionalId(r.subcategoryId) &&
    isNonNegativeAmount(r.amount) &&
    isCurrency(r.currency) &&
    isOptionalNonNegativeAmount(r.toAmount) &&
    isOptionalCurrency(r.toCurrency) &&
    FREQUENCIES.has(r.frequency as string) &&
    typeof r.interval === 'number' &&
    Number.isFinite(r.interval) &&
    r.interval >= 1 &&
    isTime(r.startDate) &&
    isTime(r.nextDate) &&
    isOptionalTime(r.endDate) &&
    isOptionalIdList(r.tagIds)
  )
}

function isValidBudget(b: unknown): boolean {
  return (
    isRecord(b) &&
    isId(b.id) &&
    isId(b.ownerId) &&
    isId(b.categoryId) &&
    isNonNegativeAmount(b.amount) &&
    isOptionalCurrency(b.currency) &&
    // A file from before Budget.month falls back to the month it was created in (see applyBackup).
    (b.month == null ? isTime(b.createdAt) : typeof b.month === 'string' && /^\d{4}-\d{2}$/.test(b.month))
  )
}

function isValidReceipt(r: unknown): boolean {
  return (
    isRecord(r) &&
    isId(r.id) &&
    isId(r.ownerId) &&
    isOptionalText(r.merchant) &&
    isOptionalTime(r.date) &&
    isOptionalCurrency(r.currency) &&
    isOptionalNonNegativeAmount(r.total) &&
    isOptionalNonNegativeAmount(r.chargedAmount) &&
    isOptionalId(r.accountId)
  )
}

/** Throws `sync.unsupportedBackupFormat` unless `payload` is a personal backup (BackupPayload) whose every record is one this app can restore and show. */
export function validateBackup(payload: unknown): asserts payload is BackupPayload {
  const ok =
    isRecord(payload) &&
    payload.version === 1 &&
    Array.isArray(payload.accounts) &&
    payload.accounts.every(isValidAccount) &&
    Array.isArray(payload.categories) &&
    payload.categories.every(isValidCategory) &&
    Array.isArray(payload.transactions) &&
    payload.transactions.every(isValidTransaction) &&
    Array.isArray(payload.templates) &&
    payload.templates.every(isValidTemplate) &&
    Array.isArray(payload.budgets) &&
    payload.budgets.every(isValidBudget) &&
    (payload.receipts == null || (Array.isArray(payload.receipts) && payload.receipts.every(isValidReceipt))) &&
    (payload.tags == null || (Array.isArray(payload.tags) && payload.tags.every(isValidTag)))
  if (!ok) throw new Error(t('sync.unsupportedBackupFormat'))
}

/** The checks a family backup's own lists need before one member's slice can be cut out of it (see extractPersonalSlice) — the slice itself then goes through validateBackup. */
function validateFamilyBackup(payload: FamilyBackupPayload): void {
  const p = payload as unknown as Record<string, unknown>
  const lists = ['users', 'accounts', 'categories', 'transactions', 'templates', 'budgets', 'receipts', 'tags']
  const ok =
    lists.every((key) => Array.isArray(p[key])) &&
    payload.users.every((u) => isRecord(u) && isId(u.id) && isText(u.email)) &&
    payload.transactions.every((tx) => isRecord(tx) && isId(tx.ownerId) && Array.isArray(tx.participantIds))
  if (!ok) throw new Error(t('sync.unsupportedBackupFormat'))
}

/** Common checks for importData()/mergeData(), all made before anything is written — returns the uid everything below gets stamped with. */
function assertImportable(payload: unknown): string {
  validateBackup(payload)
  const ownerId = useAuthStore().uid
  if (!ownerId) throw new Error(t('sync.mustSignIn'))
  // Every store mutation would hit this same guard (see stores/guards.ts) —
  // checked here so a restore is refused whole rather than partway through.
  if (useViewAsStore().isReadOnly) throw new Error(t('errors.readOnlyProfile'))
  return ownerId
}

/**
 * Raw Dexie deletes (mirroring db/reset.ts's resetAllData), not
 * accounts.remove()/transactions.remove(): accounts.remove() refuses an
 * account that still has operations, and the stores' `collection.all` is
 * viewAs/participantIds-shaped, so it could reach a transaction this
 * profile doesn't own — e.g. a cross-profile transfer a family member sent
 * you, whose `toAccountId` is one of your own accounts. Reading straight
 * from Dexie by `ownerId` instead guarantees only rows this profile
 * actually owns are ever touched. Transactions go first, and the outbox
 * sends them in that order too, so by the time an account's delete reaches
 * the server nothing of yours is left on it — only such a transfer from
 * someone else still keeps it there (the server refuses deleting an
 * account in use; it comes back, holding just that transfer). Categories
 * and tags are never wiped here — see applyBackup()'s doc comment. Runs
 * inside importData()'s transaction (see atomically).
 */
async function wipeOwnPersonalData(ownerId: string): Promise<void> {
  const [ownAccounts, ownTransactions, ownTemplates, ownBudgets, ownReceipts] = await Promise.all([
    db.accounts.where('ownerId').equals(ownerId).toArray(),
    db.transactions.filter((tx) => tx.ownerId === ownerId).toArray(),
    db.recurringTemplates.where('ownerId').equals(ownerId).toArray(),
    db.budgets.where('ownerId').equals(ownerId).toArray(),
    db.receipts.where('ownerId').equals(ownerId).toArray(),
  ])

  await deleteAndQueue('transactions', ownerId, ownTransactions.map((tx) => tx.id))
  await deleteAndQueue('accounts', ownerId, ownAccounts.map((a) => a.id))
  await deleteAndQueue('recurringTemplates', ownerId, ownTemplates.map((rec) => rec.id))
  await deleteAndQueue('budgets', ownerId, ownBudgets.map((b) => b.id))
  await deleteAndQueue('receipts', ownerId, ownReceipts.map((r) => r.id))
}

/** `id` re-pointed through `map`, or kept as it was when the map doesn't know it. */
function remapped(id: string | undefined, map: Map<string, string>): string | undefined
function remapped(id: string | null | undefined, map: Map<string, string>): string | null | undefined
function remapped(id: string | null | undefined, map: Map<string, string>): string | null | undefined {
  return id ? (map.get(id) ?? id) : id
}

/**
 * Re-creates everything in `payload` under `ownerId`, shared by importData()
 * (which wipes this profile's existing data first) and mergeData() (which
 * doesn't — see its own doc comment). Every re-imported doc is re-stamped
 * with this profile's uid (never trusting `ownerId`/`participantIds` baked
 * into the file) — otherwise re-importing an old backup, or someone else's
 * export, would silently create docs owned by a stale/foreign uid.
 *
 * Rows that don't belong to whoever actually ran the export (an old backup
 * taken while "Переглянути як" pulled in another family member's data, or a
 * cross-profile transfer whose owner is the OTHER party) are skipped rather
 * than imported under your uid: the backend enforces per-owner writes
 * anyway (accounts/transactions/budgets are owner-scoped server-side), so
 * there's no way to faithfully restore someone else's records from here,
 * and stamping them as yours would just fabricate data neither of you
 * actually entered. The counterparty's own copy of a transfer you DO own is
 * unaffected either way, since it's the same shared document elsewhere.
 *
 * Categories and tags are the exception: shared, family-wide resources (see
 * stores/categories.ts, stores/tags.ts), so they're never deleted here —
 * only reconciled against what the family already has (see below).
 *
 * Every row is built in memory first, with its new id, and each entity then
 * goes to Dexie and the outbox in one write (putAndQueue) — not a store
 * add() per row, each of which re-runs that store's liveQuery over its whole
 * table: thousands of operations took minutes that way. Runs inside the
 * caller's transaction (see atomically), so a failure anywhere writes nothing.
 */
async function applyBackup(payload: BackupPayload, ownerId: string): Promise<void> {
  const baseCurrency = useSettingsStore().baseCurrency
  const now = Date.now()

  const payloadReceipts = payload.receipts ?? []
  const sourceOwnerId =
    dominantOwnerId([...payload.accounts, ...payload.transactions, ...payload.templates, ...payload.budgets, ...payloadReceipts]) ??
    ownerId
  // By `order`: the file has them by id, and they're numbered anew below.
  const accountsToImport = payload.accounts.filter((a) => a.ownerId === sourceOwnerId).sort((a, b) => a.order - b.order)
  const transactionsToImport = payload.transactions.filter((tx) => tx.ownerId === sourceOwnerId)
  const templatesToImport = payload.templates.filter((rec) => rec.ownerId === sourceOwnerId)
  const budgetsToImport = payload.budgets.filter((b) => b.ownerId === sourceOwnerId)
  const receiptsToImport = payloadReceipts.filter((r) => r.ownerId === sourceOwnerId)

  // Every doc below gets a brand-new id on the way in, so any relational
  // field that still pointed at the OLD id (a transaction's accountId/
  // categoryId, a category's parentId, ...) would dangle once the originals
  // are gone: the transaction list would render the operation with an
  // unknown-category "?" icon, a "—" amount, and "? → ?" for a transfer.
  // These maps let every reference below get re-pointed at the
  // freshly-minted id instead.
  const accountIdMap = new Map<string, string>()
  const ownAccounts = await db.accounts.where('ownerId').equals(ownerId).toArray()
  let nextAccountOrder = ownAccounts.length ? Math.max(...ownAccounts.map((a) => a.order)) + 1 : 0
  const newAccounts: Account[] = accountsToImport.map((a) => {
    const { id: oldId, ownerId: _o, createdAt: _c, order: _ord, ...rest } = a
    const account: Account = { ...rest, currency: rest.currency || baseCurrency, id: newId(), ownerId, order: nextAccountOrder++, createdAt: now }
    accountIdMap.set(oldId, account.id)
    return account
  })

  // Categories can reference each other via parentId, but the export order
  // doesn't guarantee a parent comes before its children (each `order` is
  // only meaningful among siblings, not across the whole list) — so import
  // in dependency order instead of payload order, re-pointing each
  // parentId at its already-imported parent's new id.
  //
  // Nothing here is ever deleted (see the doc comment above) — a category
  // already matching one the family has (by kind/name/parent) is reused
  // as-is instead of creating a duplicate; only a genuinely new one gets
  // added. `liveCategories` starts from what the family has and grows as
  // this loop creates rows.
  const categoryIdMap = new Map<string, string>()
  const liveCategories = await db.categories.toArray()
  const newCategories: Category[] = []
  let remainingCategories = [...payload.categories]
  while (remainingCategories.length) {
    const ready = remainingCategories.filter((c) => c.parentId == null || categoryIdMap.has(c.parentId))
    // A dangling/cyclic parentId shouldn't happen in a well-formed export,
    // but fall back to importing everything left as top-level rather than
    // looping forever or silently dropping categories.
    const batch = ready.length ? ready : remainingCategories
    for (const c of batch) {
      const { id: oldId, ownerId: _o, createdAt: _c, order: _ord, parentId, ...rest } = c
      const newParentId = parentId != null ? (categoryIdMap.get(parentId) ?? null) : null
      const match = liveCategories.find((x) => x.parentId === newParentId && x.kind === rest.kind && x.name === rest.name)
      if (match) {
        categoryIdMap.set(oldId, match.id)
        continue
      }
      const siblings = liveCategories.filter((x) => x.parentId === newParentId)
      // Only a top-level category carries its own currency; a subcategory inherits its parent's.
      const category: Category = {
        ...rest,
        parentId: newParentId,
        currency: newParentId ? undefined : rest.currency || baseCurrency,
        id: newId(),
        ownerId,
        order: siblings.length ? Math.max(...siblings.map((x) => x.order)) + 1 : 0,
        createdAt: now,
      }
      liveCategories.push(category)
      newCategories.push(category)
      categoryIdMap.set(oldId, category.id)
    }
    const batchIds = new Set(batch.map((c) => c.id))
    remainingCategories = remainingCategories.filter((c) => !batchIds.has(c.id))
  }

  // Tags are flat (no parentId), so unlike categories above this needs no
  // dependency ordering — same reconcile-by-name, never-delete treatment,
  // just a single pass. A transaction's own tagIds are remapped through this
  // further down, once every tag has a resolved (matched-or-created) id.
  const tagIdMap = new Map<string, string>()
  const liveTags = await db.tags.toArray()
  const newTags: Tag[] = []
  for (const tg of payload.tags ?? []) {
    const match = liveTags.find((x) => x.name === tg.name)
    if (match) {
      tagIdMap.set(tg.id, match.id)
      continue
    }
    const tag: Tag = { name: tg.name, color: tg.color, archived: tg.archived ?? false, id: newId(), ownerId, createdAt: now }
    liveTags.push(tag)
    newTags.push(tag)
    tagIdMap.set(tg.id, tag.id)
  }
  // A ref that isn't in the map (payload.tags missing a row its own records
  // reference) is dropped rather than left dangling. Optional chaining keeps
  // an absent `tagIds` absent.
  const remapTags = (tagIds: string[] | undefined) => tagIds?.map((id) => tagIdMap.get(id)).filter((id): id is string => !!id)

  // Templates only reference accounts/categories — a transaction generated
  // from a template points back at it via templateId.
  const templateIdMap = new Map<string, string>()
  const newTemplates: RecurringTemplate[] = templatesToImport.map((rec) => {
    const { id: oldId, ownerId: _o, createdAt: _c, accountId, toAccountId, categoryId, subcategoryId, tagIds, ...rest } = rec
    const template: RecurringTemplate = {
      ...rest,
      accountId: remapped(accountId, accountIdMap)!,
      toAccountId: remapped(toAccountId, accountIdMap),
      categoryId: remapped(categoryId, categoryIdMap),
      subcategoryId: remapped(subcategoryId, categoryIdMap),
      tagIds: remapTags(tagIds),
      id: newId(),
      ownerId,
      createdAt: now,
    }
    templateIdMap.set(oldId, template.id)
    return template
  })

  // Receipts only reference an account — a transaction saved from a receipt
  // points back at it via receiptId.
  const receiptIdMap = new Map<string, string>()
  const newReceipts: Receipt[] = receiptsToImport.map((r) => {
    const { id: oldId, ownerId: _o, createdAt: _c, updatedAt: _u, accountId, ...rest } = r
    const receipt: Receipt = { ...rest, accountId: remapped(accountId, accountIdMap) ?? null, id: newId(), ownerId, createdAt: now, updatedAt: now }
    receiptIdMap.set(oldId, receipt.id)
    return receipt
  })

  const newTransactions: Transaction[] = transactionsToImport.map((tx) => {
    const {
      id: _id,
      ownerId: _o,
      participantIds: _p,
      createdAt: _c,
      updatedAt: _u,
      receiptId,
      accountId,
      toAccountId,
      categoryId,
      subcategoryId,
      templateId,
      tagIds,
      ...rest
    } = tx
    return {
      ...rest,
      accountId: remapped(accountId, accountIdMap)!,
      toAccountId: remapped(toAccountId, accountIdMap),
      categoryId: remapped(categoryId, categoryIdMap),
      subcategoryId: remapped(subcategoryId, categoryIdMap),
      // Dropped rather than left dangling if the source template/receipt
      // didn't come along in this same backup (templateId is otherwise only
      // used to bulk-delete a template's generated transactions, never to
      // render one; a missing receipt just ungroups the transaction).
      templateId: templateId ? templateIdMap.get(templateId) : undefined,
      receiptId: receiptId ? receiptIdMap.get(receiptId) : undefined,
      tagIds: remapTags(tagIds),
      id: newId(),
      ownerId,
      participantIds: [ownerId],
      createdAt: now,
      updatedAt: now,
    }
  })

  const newBudgets: Budget[] = budgetsToImport.map((b) => {
    const { id: _id, ownerId: _o, createdAt, categoryId, month, ...rest } = b
    return {
      ...rest,
      categoryId: remapped(categoryId, categoryIdMap)!,
      // A file exported before Budget.month existed has none — anchor it to
      // the month it was created in, same fallback the backend applies to
      // pre-existing rows (see the add-budget-month migration).
      month: month ?? monthKeyFromTimestamp(createdAt),
      id: newId(),
      ownerId,
      createdAt: now,
    }
  })

  // Parents before what points at them, the same order the outbox sends them in.
  await putAndQueue('accounts', ownerId, newAccounts)
  await putAndQueue('categories', ownerId, newCategories)
  await putAndQueue('tags', ownerId, newTags)
  await putAndQueue('recurringTemplates', ownerId, newTemplates)
  await putAndQueue('receipts', ownerId, newReceipts)
  await putAndQueue('transactions', ownerId, newTransactions)
  await putAndQueue('budgets', ownerId, newBudgets)
}

/**
 * The file's own base currency and theme, once its data is in — absent when
 * this payload came from extractPersonalSlice() (see
 * BackupPayload.settings's own doc comment): a family export has no
 * per-member settings to restore, so this profile's current ones stay.
 * Best-effort: the data is what matters, and it's already saved.
 */
async function applyBackupSettings(payload: BackupPayload): Promise<void> {
  const fileSettings = payload.settings
  if (!fileSettings) return
  const settings = useSettingsStore()
  try {
    if (isCurrency(fileSettings.baseCurrency)) await settings.setBaseCurrency(fileSettings.baseCurrency)
    if (THEMES.has(fileSettings.theme)) await settings.setTheme(fileSettings.theme as 'system' | 'light' | 'dark')
  } catch (error) {
    console.warn('[backup] restoring the file’s settings failed', error)
  }
}

/**
 * Restores a backup into the CURRENTLY SIGNED-IN profile, REPLACING
 * everything it currently owns (accounts/transactions/templates/budgets/
 * receipts — see wipeOwnPersonalData()) with what's in the file. Use this for "undo my
 * recent changes" / "reinstalled the app, get my data back". For bringing a
 * separately-tracked history INTO an existing profile without erasing what's
 * already there (e.g. joining the family after tracking finances solo), use
 * mergeData() instead. See applyBackup()'s doc comment for what happens to
 * each entity and to rows this profile doesn't own.
 *
 * In this order, so a bad file or a failure can't cost the data being
 * replaced: the whole file is checked first (see validateBackup); then
 * what's being replaced is downloaded as a backup of its own, the same
 * safety net stores/server.ts gives before a server switch; then the delete
 * and the new rows are written in one transaction, outbox included (see
 * atomically), so a closed tab or a full disk leaves the old data, never a
 * mix — and none of the deletes reach the server unless all of it landed.
 */
export async function importData(payload: BackupPayload): Promise<void> {
  const ownerId = assertImportable(payload)
  await backupBeforeReplacing(ownerId)
  await atomically(async () => {
    await wipeOwnPersonalData(ownerId)
    await applyBackup(payload, ownerId)
  })
  await applyBackupSettings(payload)
}

/** Downloads this profile's current data before importData() replaces it — skipped when there's nothing of its own yet. */
async function backupBeforeReplacing(ownerId: string): Promise<void> {
  const [accountCount, transactionCount] = await Promise.all([
    db.accounts.where('ownerId').equals(ownerId).count(),
    db.transactions.filter((tx) => tx.ownerId === ownerId).count(),
  ])
  if (!accountCount && !transactionCount) return
  // Not best-effort: without it, a restore from the wrong file would have no way back.
  downloadBackup(await exportData())
}

/**
 * Adds a backup's accounts/categories/transactions/templates/budgets/
 * receipts ON TOP OF whatever this profile already has, instead of
 * replacing it — for
 * someone who tracked their finances separately (local mode, or a personal
 * server) and is now joining this family: nothing of theirs exists here yet,
 * so there's nothing to wipe, and going through importData()'s replace path
 * would be actively wrong once they DO have family data (it would erase it).
 * Same id-remapping and shared-category reconciliation as importData() — see
 * applyBackup()'s doc comment. Note this only merges the new rows in; it
 * doesn't try to detect/merge duplicate ACCOUNTS the way categories are
 * reconciled (e.g. a "Готівка" from each side won't be combined) — that's
 * left for the user to tidy up by hand afterwards. Checked whole and
 * written in one transaction, like importData().
 */
export async function mergeData(payload: BackupPayload): Promise<void> {
  const ownerId = assertImportable(payload)
  await atomically(() => applyBackup(payload, ownerId))
  await applyBackupSettings(payload)
}

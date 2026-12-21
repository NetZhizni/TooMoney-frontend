import http from './http'
import type { ReceiptImages } from '../utils/imageCompress'

/**
 * Один пункт, на які бекенд розбив чек (див. backend/src/services/internal/
 * receipt/scanReceipt.js) — ще НЕ справжня Transaction: без id/рахунку/
 * валюти, поки користувач не збереже її (див. ReceiptEditModal.vue).
 */
export interface ScannedOperation {
  type: 'expense' | 'income'
  note: string | null
  amount: number // у валюті самого чека (ScanReceiptResult.currency)
  categoryId: string | null
  subcategoryId: string | null
  // Лише коли categoryId = null: категорія, яку Gemini пропонує створити для
  // цієї позиції (parentId — наявна верхня категорія того ж kind, під якою
  // вона буде підкатегорією, або null). Бекенд групує позиції без категорії
  // саме за нею, тож одна "Створити «Посуд»" стосується всього посуду.
  suggestedCategory?: { name: string; parentId: string | null } | null
}

export interface ScanReceiptResult {
  merchant: string | null
  date: number | null // epoch ms, або null, якщо дату не розпізнано
  currency: string | null // ISO 4217 валюта самого чека (RON для «Lei»), або null, якщо не розпізнано
  total?: number | null // TOTAL чека в його валюті, як надруковано; звірку з позиціями робить фронт
  // Сума у валюті картки, якщо термінал її надрукував (DCC) — тоді "Списано
  // з рахунку" заповнюється сам, без оцінки за курсом.
  chargedAmount?: number | null
  chargedCurrency?: string | null
  operations: ScannedOperation[]
}

// Бекенд перебирає кілька моделей Gemini і сам здається через 90 с (див.
// backend/src/util/gemini.js, SCAN_DEADLINE_MS), тож типові 30 с http.ts
// обірвали б скан, який ще мав шанс вдатися. Запас понад 90 с — на
// завантаження фото повільним мобільним інтернетом. Але й не без кінця:
// завислий запит інакше крутився б вічно.
const SCAN_TIMEOUT_MS = 2 * 60_000

/**
 * POST /api/receipts/scan — надсилає фото чека, повертає розпізнаний
 * чернетковий список операцій (нічого не зберігається на бекенді).
 * Довгий чек іде ще й частинами (`parts`, див. utils/receiptParts.ts), які
 * бекенд читає замість цілого фото; ціле лишається для серверів, старших за
 * частини. `signal` скасовує запит (закрили вікно чи почали інший скан).
 */
export async function scanReceipt({ whole, parts }: ReceiptImages, signal?: AbortSignal): Promise<ScanReceiptResult> {
  const body = {
    image: whole.base64,
    mimeType: whole.mimeType,
    ...(parts.length ? { parts: parts.map((part) => ({ image: part.base64, mimeType: part.mimeType })) } : {}),
  }
  const { data } = await http.post<ScanReceiptResult>('/receipts/scan', body, { timeout: SCAN_TIMEOUT_MS, signal })
  return data
}

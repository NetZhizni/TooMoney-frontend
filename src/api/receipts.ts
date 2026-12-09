import http from './http'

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

/**
 * POST /api/receipts/scan — надсилає фото чека, повертає розпізнаний
 * чернетковий список операцій (нічого не зберігається на бекенді).
 */
export async function scanReceipt(imageBase64: string, mimeType: string): Promise<ScanReceiptResult> {
  // Без обмеження часу: бекенд сам чекає на Gemini до 2 хв на модель і
  // перебирає кілька моделей (див. backend/src/util/gemini.js), тож
  // типовий таймаут http.ts обірвав би скан, який ще мав шанс вдатися.
  const { data } = await http.post<ScanReceiptResult>('/receipts/scan', { image: imageBase64, mimeType }, { timeout: 0 })
  return data
}

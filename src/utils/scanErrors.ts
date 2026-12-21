import { t } from '../i18n'

type ErrorData = Record<string, unknown> | undefined

/**
 * Backend business errors carry a stable `.code` (+ optional `.data`, e.g.
 * `retrySeconds`) — see backend's util/gemini.js and services/internal/
 * receipt/scanReceipt.js. `.message` itself is English-only (server logs),
 * so it's never shown to the user.
 */
const CODE_MESSAGES: Partial<Record<string, (data: ErrorData) => string>> = {
  RECEIPT_IMAGE_REQUIRED: () => t('receipts.scanErrors.imageRequired'),
  RECEIPT_UNSUPPORTED_FORMAT: (data) => t('receipts.scanErrors.unsupportedFormat', { format: String(data?.mimeType ?? '') }),
  RECEIPT_IMAGE_TOO_LARGE: () => t('receipts.scanErrors.imageTooLarge'),
  RECEIPT_NO_OPERATIONS_DETECTED: () => t('receipts.scanErrors.noOperations'),
  GEMINI_OVERLOADED: () => t('receipts.scanErrors.overloaded'),
  GEMINI_RATE_LIMITED: (data) =>
    data?.retrySeconds
      ? t('receipts.scanErrors.rateLimitedIn', { seconds: String(data.retrySeconds) })
      : t('receipts.scanErrors.rateLimited'),
  // The server's own setup: only whoever runs it can fix these.
  GEMINI_API_KEY_MISSING: () => t('receipts.scanErrors.geminiKeyMissing'),
  GEMINI_KEY_INVALID: () => t('receipts.scanErrors.geminiKeyInvalid'),
  GEMINI_UNREACHABLE: () => t('receipts.scanErrors.geminiUnreachable'),
  GEMINI_MODELS_UNAVAILABLE: () => t('receipts.scanErrors.geminiModelsUnavailable'),
  // Gemini answered, but with nothing usable: worth another go.
  GEMINI_EMPTY_RESPONSE: () => t('receipts.scanErrors.geminiEmpty'),
  GEMINI_INVALID_JSON: () => t('receipts.scanErrors.geminiInvalidJson'),
  GEMINI_REQUEST_FAILED: () => t('receipts.scanErrors.geminiFailed'),
}

// What a proxy in front of the API answers on its own, with no code of ours:
// it gave up waiting for the API (nginx's 504, Cloudflare's 524), or
// couldn't reach it at all (502/503: down or restarting).
const PROXY_TIMEOUT_STATUSES = new Set([504, 524])
const PROXY_UNREACHABLE_STATUSES = new Set([502, 503])

interface RequestError {
  code?: string
  response?: { status?: number; data?: unknown }
}

/**
 * What to tell the user about a failed receipt scan (api/receipts.ts's
 * scanReceipt). Only an answer about the photo itself asks for another one:
 * a request that timed out — the app's own SCAN_TIMEOUT_MS, or a proxy's —
 * or never reached the server says so instead. A Gemini failure with no
 * copy of its own (a code from a newer server) gets the general Gemini one.
 * Anything else (an unexpected 500, …) falls back to the generic
 * `receipts.scanFailed`.
 */
export function scanErrorMessage(error: unknown): string {
  const { code, response } = (error ?? {}) as RequestError
  const body = response?.data as { code?: unknown; data?: ErrorData } | string | undefined
  const bodyCode = typeof body === 'object' && typeof body?.code === 'string' ? body.code : undefined
  const toMessage = bodyCode ? CODE_MESSAGES[bodyCode] : undefined
  if (toMessage) return toMessage(typeof body === 'object' ? body.data : undefined)
  if (bodyCode?.startsWith('GEMINI_')) return t('receipts.scanErrors.geminiFailed')

  if (!response) {
    // axios's own timeout is ECONNABORTED (ETIMEDOUT with transitional.clarifyTimeoutError);
    // no answer for any other reason is the connection (ERR_NETWORK).
    return code === 'ECONNABORTED' || code === 'ETIMEDOUT' ? t('receipts.scanErrors.timeout') : t('receipts.scanErrors.network')
  }
  if (!bodyCode && PROXY_TIMEOUT_STATUSES.has(response.status ?? 0)) return t('receipts.scanErrors.timeout')
  if (!bodyCode && PROXY_UNREACHABLE_STATUSES.has(response.status ?? 0)) return t('receipts.scanErrors.network')
  return t('receipts.scanFailed')
}

import { describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import { scanErrorMessage } from '../scanErrors'
import en from '../../i18n/locales/en'

// The real i18n pulls in the browser (i18n -> api/http -> window): messages are their keys here.
vi.mock('../../i18n', () => ({ t: (key: string, params?: object) => (params ? `${key}${JSON.stringify(params)}` : key) }))

// What axios rejects with, as the receipt scan sees it.
const answered = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', undefined, undefined, { status, data } as AxiosResponse)

describe('scanErrorMessage', () => {
  it('uses the copy for the backend’s own code', () => {
    expect(scanErrorMessage(answered(503, { code: 'GEMINI_OVERLOADED' }))).toBe('receipts.scanErrors.overloaded')
    expect(scanErrorMessage(answered(422, { code: 'RECEIPT_NO_OPERATIONS_DETECTED' }))).toBe('receipts.scanErrors.noOperations')
    expect(scanErrorMessage(answered(429, { code: 'GEMINI_RATE_LIMITED', data: { retrySeconds: 32 } }))).toBe(
      'receipts.scanErrors.rateLimitedIn{"seconds":"32"}',
    )
  })

  it('says the server took too long, not that the photo is wrong, when the request timed out', () => {
    expect(scanErrorMessage(new AxiosError('timeout of 120000ms exceeded', 'ECONNABORTED'))).toBe('receipts.scanErrors.timeout')
    expect(scanErrorMessage(new AxiosError('timeout of 120000ms exceeded', 'ETIMEDOUT'))).toBe('receipts.scanErrors.timeout')
  })

  it('says so when a proxy in front of the server gave up waiting', () => {
    expect(scanErrorMessage(answered(504, '<html>504 Gateway Time-out</html>'))).toBe('receipts.scanErrors.timeout')
    expect(scanErrorMessage(answered(524, ''))).toBe('receipts.scanErrors.timeout')
  })

  it('blames the connection when the server couldn’t be reached', () => {
    expect(scanErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe('receipts.scanErrors.network')
    expect(scanErrorMessage(answered(502, '<html>502 Bad Gateway</html>'))).toBe('receipts.scanErrors.network')
  })

  it('has copy of its own for every Gemini failure', () => {
    const cases: [string, number, string][] = [
      ['GEMINI_API_KEY_MISSING', 500, 'receipts.scanErrors.geminiKeyMissing'],
      ['GEMINI_KEY_INVALID', 502, 'receipts.scanErrors.geminiKeyInvalid'],
      ['GEMINI_UNREACHABLE', 502, 'receipts.scanErrors.geminiUnreachable'],
      ['GEMINI_MODELS_UNAVAILABLE', 502, 'receipts.scanErrors.geminiModelsUnavailable'],
      ['GEMINI_EMPTY_RESPONSE', 502, 'receipts.scanErrors.geminiEmpty'],
      ['GEMINI_INVALID_JSON', 502, 'receipts.scanErrors.geminiInvalidJson'],
      ['GEMINI_REQUEST_FAILED', 502, 'receipts.scanErrors.geminiFailed'],
      ['GEMINI_SOMETHING_NEW', 502, 'receipts.scanErrors.geminiFailed'],
    ]
    for (const [code, status, key] of cases) expect(scanErrorMessage(answered(status, { code })), code).toBe(key)
  })

  it('falls back to the generic copy for anything else', () => {
    expect(scanErrorMessage(answered(500, { message: 'boom' }))).toBe('receipts.scanFailed')
  })

  it('asks for another photo only where the photo may be the cause', () => {
    const notAboutPhoto = ['timeout', 'network', 'geminiKeyMissing', 'geminiKeyInvalid', 'geminiUnreachable', 'geminiModelsUnavailable', 'geminiInvalidJson', 'geminiFailed'] as const
    for (const key of notAboutPhoto) expect(en[`receipts.scanErrors.${key}`], key).not.toMatch(/photo/i)
  })
})

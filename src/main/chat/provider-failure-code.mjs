import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'
import { summaryProviderFailure } from './continuity/summary-provider-failure.mjs'

const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'EHOSTDOWN', 'ENETDOWN', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
])
const SILENT_CODES = new Set([
  'PROVIDER_STREAM_STALE', 'PROVIDER_RESPONSE_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
])
const PROVIDER_DOWN_CODES = new Set([
  'SERVER_ERROR', 'INTERNAL_ERROR', 'API_ERROR', 'OVERLOADED_ERROR', 'SERVER_IS_OVERLOADED', 'SERVER_OVERLOADED',
  'SERVICE_UNAVAILABLE_ERROR',
])

// ADDOM could not save the turn: its own database, a full or read-only disk, or a record over its limit.
const OWN_STORAGE_CODES = new Set(['ADDOM_STORAGE_FAILED', 'ERR_SQLITE_ERROR', 'ENOSPC', 'EROFS'])

function parsedError(body) {
  try { return JSON.parse(String(body || ''))?.error } catch { return null }
}

// Every code and the HTTP status on the error and its causes. Codes only, never the message text.
function readSignals(error) {
  const codes = new Set()
  let status = 0
  for (let current = error, depth = 0; current && typeof current === 'object' && depth < 6; depth += 1) {
    const details = [current.data?.error, parsedError(current.responseBody), current.error]
      .filter((value) => value && typeof value === 'object')
    const values = [
      current.code, current.type, current.planErrorCode, current.providerErrorType,
      ...details.flatMap((detail) => [detail.code, detail.type, detail.status,
        ...(Array.isArray(detail.details) ? detail.details.map((entry) => entry?.reason) : [])]),
    ]
    for (const value of values) if (typeof value === 'string' && value.trim()) codes.add(value.trim().toUpperCase())
    status ||= Number(current.statusCode || current.status) || 0
    current = current.cause || current.lastError
  }
  return { status, codes, hasAny: (set) => [...codes].some((code) => set.has(code)) }
}

/** The same codes for a failed compaction, whose error carries the summary call's typed cause. */
export function compactionFailureCode(failure) {
  if (failure?.accountPlanLimit) return 'account_plan_limit'
  if (failure?.category === 'billing') return 'billing'
  if (failure?.category === 'auth' && failure.status !== 403) return 'key_rejected'
  // A rate limit has its own notice, with the time the provider allows a retry.
  return failure?.category === 'quota' ? 'rate_limited' : ''
}

/**
 * Why a model request failed, when the provider or the connection says so in a code or a status.
 * Returns a code from common/chat/provider-error-code.mjs, or '' when the cause is not certain.
 */
export function resolveProviderFailureCode(error, { providerId = '' } = {}) {
  if (!error || typeof error !== 'object') return ''
  const provider = String(providerId || '').trim().toLowerCase()
  const local = Boolean(localAgentProvider(provider))
  const { status, codes, hasAny } = readSignals(error)
  if (hasAny(OWN_STORAGE_CODES)) return 'addom_storage_failed'
  // A chat request names one thing that can be missing, its model: Anthropic answers 404 for a retired
  // one and Ollama for one that is not installed (platform.claude.com model deprecations and
  // docs.ollama.com API errors, read 2026-12-19). OpenAI requests can also name stored files and
  // responses, so there only its own code counts. LM Studio documents no such answer.
  if (codes.has('MODEL_NOT_FOUND') || (status === 404 && !['openai', 'lmstudio'].includes(provider))) return 'model_unavailable'
  if (hasAny(SILENT_CODES)) return 'model_silent'
  if (hasAny(UNREACHABLE_CODES)) return local ? 'local_server_off' : 'network_unreachable'
  if (codes.has('PROVIDER_STREAM_INTERRUPTED')) return 'connection_closed'
  // Past this point a local server fails for reasons of its own, which nothing in ADDOM's settings fixes.
  if (local) return ''
  if (codes.has('API_KEY_INVALID')) return 'key_rejected'
  const failure = summaryProviderFailure(error)
  // A 403 can mean a region, a moderation refusal or a missing permission, so it names no cause.
  if (failure.category === 'auth' && failure.status !== 403) return 'key_rejected'
  if (failure.category === 'billing') return 'billing'
  if (failure.category === 'rate_limit' || failure.category === 'quota') return 'rate_limited'
  if (status >= 500 || hasAny(PROVIDER_DOWN_CODES)) return 'provider_down'
  return ''
}

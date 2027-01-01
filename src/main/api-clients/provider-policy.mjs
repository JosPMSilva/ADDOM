import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'

const DEFAULT_RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504])
const DEFAULT_RETRYABLE_CODES = new Set([
  'ABORT_ERR',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'EPIPE',
  'ETIMEDOUT',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
])
// Error codes OpenAI documents as passing (error-codes and agents errors guides, read 2026-11-14). They
// can arrive inside a stream as an `error` event with no HTTP status.
const RETRYABLE_PROVIDER_ERROR_CODES = new Set([
  'server_error', 'internal_error', 'server_is_overloaded', 'server_overloaded', 'rate_limit_exceeded',
  'slow_down', 'connection_failed', 'request_timeout',
])

export const PROVIDER_POLICY = Object.freeze({
  modelFetch: Object.freeze({
    timeoutMs: 3500,
    retries: 2,
    baseDelayMs: 180,
    maxDelayMs: 1200,
  }),
  // Local servers answer at once or are not running; retrying a refused port only delays every
  // provider list read while LM Studio or Ollama is off.
  localProbe: Object.freeze({
    timeoutMs: 3500,
    retries: 0,
    baseDelayMs: 0,
    maxDelayMs: 0,
  }),
  stream: Object.freeze({
    timeoutMs: 300_000,
    // Reasoning models can stream nothing for minutes while they think (hidden reasoning sends no
    // event), and local models can pause while they load or generate: every route waits 20 minutes
    // between chunks. Tool arguments past a size cap stop counting as progress, and a whitespace loop
    // inside them ends the attempt at once (provider-stream-trace.mjs).
    idleTimeoutMs: 1_200_000,
    // A cloud provider starts its response within seconds, before any thinking (0.3–2.3 s measured on three routes), so a request with no response after two minutes is dead and reconnects.
    // A local model may load before it answers, so local routes wait for their first progress instead.
    responseTimeoutMs: 120_000,
    localFirstProgressTimeoutMs: 300_000,
    // A failed step reconnects unless the failure says a resend cannot pass: up to ten times, the
    // first five after 5 s each and the others after 15 s each (100 s in all). A timeout reconnects at most three times, and a
    // stall, which has already waited the whole idle time, once.
    retries: 10,
    quickRetries: 5,
    quickDelayMs: 5000,
    slowDelayMs: 15_000,
    timeoutReconnects: 3,
    stallReconnects: 1,
    // With no network path (no DNS, network down), the step keeps waiting for the network for up to an
    // hour, at the same pace.
    offlineBudgetMs: 3_600_000,
    // A provider error event with no transient code reconnects once, and so does any event after answer
    // text was shown (keeping that text): it can come from what the model wrote (a local server failing to
    // parse its tool call), so one resample is worth it and more are not.
    streamErrorReconnects: 1,
    // Inline completions in the editor are short and replaced by the next keystroke.
    inlineRetries: 3,
    inlineBaseDelayMs: 2000,
    inlineMaxDelayMs: 10_000,
  }),
  // Provider token-count endpoints: one attempt, a short deadline, and a route
  // cooldown after a rate limit or a missing endpoint.
  tokenCount: Object.freeze({
    timeoutMs: 3000,
    captureTimeoutMs: 1000,
    retries: 0,
    cooldownMs: 60_000,
  }),
})

export function resolveProviderFirstProgressTimeoutMs({ providerId, idleTimeoutMs, timeoutMs = 0 }) {
  if (!(idleTimeoutMs > 0)) return 0
  // A local model can be loading or prefilling before any stream activity exists.
  const initial = localAgentProvider(String(providerId || '').trim())
    ? Math.max(idleTimeoutMs, PROVIDER_POLICY.stream.localFirstProgressTimeoutMs)
    : Math.min(idleTimeoutMs, PROVIDER_POLICY.stream.responseTimeoutMs)
  return timeoutMs > 0 ? Math.min(initial, timeoutMs) : initial
}

function normalizeHeadersMap(headers = {}) {
  if (!headers || typeof headers !== 'object') return {}
  const next = {}
  const entries = typeof headers.forEach === 'function'
    ? (() => {
        const out = []
        try {
          headers.forEach((value, key) => out.push([key, value]))
        } catch {
          return []
        }
        return out
      })()
    : Object.entries(headers)
  for (const [rawKey, rawValue] of entries) {
    const key = String(rawKey || '').trim().toLowerCase()
    if (!key) continue
    next[key] = Array.isArray(rawValue) ? String(rawValue[0] || '') : String(rawValue || '')
  }
  return next
}

function flattenProviderErrorText(err) {
  const parts = [
    err?.message,
    err?.responseBody,
    err?.data?.error?.message,
    err?.cause?.message,
    err?.cause?.responseBody,
    err?.cause?.data?.error?.message,
  ]
  return parts
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join('\n')
}

const LOCAL_INVALID_PROMPT_NAMES = new Set([
  'AI_InvalidPromptError',
  'InvalidPromptError',
  'AI_TypeValidationError',
])
const RETRY_MESSAGE_HEADER_MAX_CHARS = 300

function firstLineCapped(value, maxChars = RETRY_MESSAGE_HEADER_MAX_CHARS) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const newline = text.indexOf('\n')
  const line = newline >= 0 ? text.slice(0, newline).trim() : text
  return line.slice(0, maxChars)
}

// Local SDK prompt/schema validation errors never reached the provider and can embed
// serialized conversation text in err.message.
export function isLocalInvalidPromptError(err) {
  if (!err || typeof err !== 'object') return false
  if (getProviderErrorStatusCode(err) > 0) return false
  if (err.responseBody || err.cause?.responseBody) return false
  for (let current = err, depth = 0; current && typeof current === 'object' && depth < 5; current = current.cause || current.lastError, depth += 1) {
    const name = String(current.name || '').trim()
    const code = String(current.code || '').trim()
    if (LOCAL_INVALID_PROMPT_NAMES.has(name) || code === 'AI_InvalidPromptError' || code === 'INVALID_PROMPT') {
      return true
    }
  }
  return false
}

// Restrict prose retry matching to provider-supplied error bodies plus the short header
// line of local messages so embedded prompt payloads cannot trigger false retries.
function retrySignalText(err) {
  const parts = [
    firstLineCapped(err?.message),
    err?.responseBody,
    err?.data?.error?.message,
    firstLineCapped(err?.cause?.message),
    err?.cause?.responseBody,
    err?.cause?.data?.error?.message,
  ]
  return parts
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join('\n')
}

function parseRetryDelaySecondsFromText(text = '') {
  const raw = String(text || '')
  if (!raw) return 0
  const direct = /(?:retry|try again)\s+in\s+(\d+(?:\.\d+)?)s/i.exec(raw)
  if (direct) return Math.max(0, Math.ceil(Number(direct[1] || 0)))
  const retryDelay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(raw)
  if (retryDelay) return Math.max(0, Math.ceil(Number(retryDelay[1] || 0)))
  return 0
}

function parseRetryAfterSecondsFromHeaders(err) {
  const headerSources = [
    err?.responseHeaders,
    err?.cause?.responseHeaders,
  ]
  for (const source of headerSources) {
    const headers = normalizeHeadersMap(source)
    const retryAfterRaw = String(headers['retry-after'] || '').trim()
    if (!retryAfterRaw) continue
    const seconds = Number(retryAfterRaw)
    if (Number.isFinite(seconds) && seconds > 0) return Math.max(1, Math.ceil(seconds))
    const retryAt = Date.parse(retryAfterRaw)
    if (Number.isFinite(retryAt) && retryAt > Date.now()) return Math.ceil((retryAt - Date.now()) / 1000)
  }
  return 0
}

export function getProviderErrorStatusCode(err) {
  const status = Number(
    err?.statusCode
    ?? err?.status
    ?? err?.cause?.statusCode
    ?? err?.cause?.status,
  )
  return Number.isFinite(status) ? status : 0
}

export function getProviderRetryAfterSeconds(err) {
  const fromHeaders = parseRetryAfterSecondsFromHeaders(err)
  if (fromHeaders > 0) return fromHeaders
  return parseRetryDelaySecondsFromText(flattenProviderErrorText(err))
}

/**
 * The provider account has no credit or paid quota left. Retrying cannot help; the user has to
 * add credit or pick another provider or model.
 */
export function isProviderBillingError(err) {
  if (getProviderErrorStatusCode(err) === 402) return true
  const text = flattenProviderErrorText(err).toLowerCase()
  if (!text) return false
  return (
    text.includes('credit balance is too low')
    || text.includes('insufficient credits')
    || text.includes('insufficient_quota')
    || text.includes('purchase credits')
    || text.includes('payment required')
    || text.includes('prepayment credits are depleted')
  )
}

// The provider's own wording for a failed request, without the SDK wrapper text.
export function getProviderErrorDisplayMessage(err, { maxLength = 400 } = {}) {
  const fromBody = (body) => {
    try { return JSON.parse(String(body || ''))?.error?.message } catch { return '' }
  }
  const candidates = [
    err?.data?.error?.message,
    fromBody(err?.responseBody),
    err?.cause?.data?.error?.message,
    fromBody(err?.cause?.responseBody),
    err?.message,
  ]
  const text = candidates.map((value) => String(value ?? '').replace(/\s+/g, ' ').trim()).find(Boolean) || ''
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

export function isProviderQuotaExceededError(err) {
  const text = flattenProviderErrorText(err).toLowerCase()
  if (!text) return false
  return (
    text.includes('quota exceeded')
    || text.includes('resource_exhausted')
    || text.includes('insufficient_quota')
    || text.includes('quota failure')
    || text.includes('billing details')
    || text.includes('generate_content_free_tier_requests')
    || text.includes('perdayperproject')
    || text.includes('per day per project')
    || text.includes('usage limit')
  )
}

function sleep(ms, signal = null) {
  if (signal?.aborted) return Promise.reject(signal.reason || new Error('Retry cancelled'))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(signal.reason || new Error('Retry cancelled'))
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

function retryDelay(attempt, { baseDelayMs, maxDelayMs }) {
  const exp = Math.min(maxDelayMs, baseDelayMs * (2 ** Math.max(0, attempt - 1)))
  const low = Math.max(1, Math.floor(exp * 0.5))
  return low + Math.floor(Math.random() * (exp - low + 1))
}

export function isRetryableProviderError(err) {
  // ChatGPT plan errors (openai-plan-errors.mjs) say whether they pass.
  if (err?.code === 'chatgpt_plan_error') return err.isRetryable === true
  if (isLocalInvalidPromptError(err)) return false
  const status = getProviderErrorStatusCode(err)
  if (status === 429 && isProviderQuotaExceededError(err)) {
    return false
  }
  if (Number.isFinite(status) && DEFAULT_RETRYABLE_STATUS.has(status)) {
    return true
  }
  if (Number.isFinite(status) && status >= 400 && status < 500) {
    return false
  }

  const code = String(err?.code ?? err?.cause?.code ?? '').toUpperCase()
  if (code && DEFAULT_RETRYABLE_CODES.has(code)) {
    return true
  }

  const msg = retrySignalText(err).toLowerCase()
  if (isProviderQuotaExceededError(err)) {
    return false
  }
  if (RETRYABLE_PROVIDER_ERROR_CODES.has(code.toLowerCase())) return true
  return (
    msg.includes('timed out')
    || msg.includes('timeout')
    || msg.includes('network')
    || msg.includes('rate limit')
    || msg.includes('temporarily unavailable')
    || msg.includes('ecconn')
    || /status\s+5\d\d/.test(msg)
  )
}

export async function withRetry(fn, {
  retries = 0,
  baseDelayMs = 200,
  maxDelayMs = 2000,
  retryableFn = isRetryableProviderError,
  onRetry = null,
  abortSignal = null,
  // Returns the wait before the next attempt, when the call sets its own pace.
  delayFor = null,
} = {}) {
  let attempt = 0
  let lastError = null

  while (attempt <= retries) {
    attempt += 1
    try {
      return await fn({ attempt })
    } catch (err) {
      lastError = err
      const shouldRetry = attempt <= retries && retryableFn(err, { attempt })
      if (!shouldRetry) throw err

      const status = getProviderErrorStatusCode(err)
      // RFC 9110 §10.2.3: Retry-After governs 429/503 wait windows. Edge proxies
      // attach generic 60-120s Retry-After headers to 502/504 gateway faults,
      // which should still retry on normal exponential backoff.
      const retryAfterMs = !status || status === 429 || status === 503
        ? getProviderRetryAfterSeconds(err) * 1000
        : 0
      const delayMs = Math.max(delayFor?.(attempt) ?? retryDelay(attempt, { baseDelayMs, maxDelayMs }), retryAfterMs)
      // Longer rate-limit windows need a later user retry, not a silent active turn.
      if (delayMs > 30_000) throw err
      if (typeof onRetry === 'function') {
        onRetry({ attempt, delayMs, error: err })
      }
      await sleep(delayMs, abortSignal)
    }
  }

  throw lastError
}

function timeoutSignal(timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return null
  return AbortSignal.timeout(Math.round(timeoutMs))
}

export function combineSignals(...signals) {
  const filtered = signals.filter(Boolean)
  if (filtered.length === 0) return undefined
  if (filtered.length === 1) return filtered[0]
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(filtered)
  return filtered[0]
}

export function buildTimeoutSignal(timeoutMs, existingSignal = undefined) {
  const timeout = timeoutSignal(timeoutMs)
  return combineSignals(existingSignal, timeout)
}

export function createProviderStreamStaleError({
  providerId = '',
  timeoutMs = 0,
  message = '',
  code = 'provider_stream_stale',
} = {}) {
  const normalizedTimeoutMs = Math.max(0, Math.round(Number(timeoutMs || 0) || 0))
  const fallbackMessage = normalizedTimeoutMs > 0
    ? `Provider stream went stale after ${normalizedTimeoutMs} ms without progress.`
    : 'Provider stream went stale without progress.'
  const error = new Error(String(message || fallbackMessage).trim() || fallbackMessage)
  error.name = 'TimeoutError'
  error.code = String(code || 'provider_stream_stale').trim().toLowerCase() || 'provider_stream_stale'
  error.providerId = String(providerId || '').trim() || undefined
  error.streamStale = true
  error.timeoutMs = normalizedTimeoutMs
  return error
}

// A whitespace loop inside a tool call's arguments; still a stale stream, so the step reconnects.
export function createProviderStreamRunawayError({ providerId = '' } = {}) {
  return createProviderStreamStaleError({ providerId, code: 'provider_stream_runaway_arguments',
    message: 'The model repeated whitespace inside a tool call; the step was restarted.' })
}

// The SDK reports `interrupted` when a stream closes without the provider's finish event.
export function createProviderStreamInterruptedError({ providerId = '' } = {}) {
  const error = new Error('Provider stream closed before the response finished.')
  error.code = 'provider_stream_interrupted'
  error.providerId = String(providerId || '').trim() || undefined
  return error
}

// Provider codes that say sending the same request again cannot pass.
const FINAL_STREAM_ERROR_CODES = new Set([
  'authentication_error', 'permission_error', 'permission_denied', 'invalid_api_key', 'api_key_invalid',
  'invalid_request_error', 'invalid_request', 'invalid_argument', 'invalid_prompt',
  'model_not_found', 'not_found_error', 'request_too_large',
  'context_length_exceeded', 'content_filter', 'content_policy_violation',
  'insufficient_quota', 'billing_error',
])

// No route to the network: the machine is offline or its DNS is down.
const OFFLINE_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN'])
const CERTIFICATE_CODE = /^(CERT_|ERR_TLS_|UNABLE_TO_|SELF_SIGNED_|DEPTH_ZERO_)/
const CONNECTION_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'EPIPE', 'ETIMEDOUT', 'EHOSTDOWN'])
const RESENDABLE_STATUS = new Set([408, 409, 425, 429])

function errorChain(err) {
  const chain = []
  for (let current = err, depth = 0; current && typeof current === 'object' && depth < 6; depth += 1) {
    chain.push(current)
    current = current.cause || current.lastError
  }
  return chain
}

/**
 * How a failed model step reconnects: 'final' (a resend cannot pass), 'offline' (no network path),
 * 'timeout', 'stall' (the whole idle time passed), or 'retry'. Anything the provider or the connection
 * reports reconnects unless it is known to be final; errors raised before the request (invalid prompt,
 * unknown tool, ADDOM's own faults) are final, so a bug never shows as a reconnect.
 */
export function classifyStreamFailure(err, { providerId = '', isStreamProviderError = null } = {}) {
  if (!err || typeof err !== 'object') return 'final'
  // ChatGPT plan errors (openai-plan-errors.mjs) say whether they pass.
  if (err.code === 'chatgpt_plan_error') return err.isRetryable === true ? 'retry' : 'final'
  if (isLocalInvalidPromptError(err) || isProviderQuotaExceededError(err) || isProviderBillingError(err)) return 'final'
  const status = getProviderErrorStatusCode(err)
  if (status >= 400 && status < 500 && !RESENDABLE_STATUS.has(status)) return 'final'
  const chain = errorChain(err)
  const marks = chain.flatMap((e) => [e.type, e.providerErrorType, e.code, e.data?.error?.code, e.data?.error?.type])
    .map((value) => String(value ?? '').trim().toLowerCase()).filter(Boolean)
  if (marks.some((mark) => FINAL_STREAM_ERROR_CODES.has(mark))) return 'final'
  const codes = chain.map((e) => String(e.code ?? '').trim().toUpperCase()).filter(Boolean)
  if (codes.some((code) => CERTIFICATE_CODE.test(code))) return 'final'
  // A local server that refuses or cannot be reached is not running; reconnecting cannot start it.
  if (localAgentProvider(String(providerId || '').trim())
    && codes.some((code) => code === 'ECONNREFUSED' || OFFLINE_CODES.has(code))) return 'final'
  if (codes.some((code) => OFFLINE_CODES.has(code))) return 'offline'
  if (isProviderStreamStaleError(err)) {
    if (err.code === 'provider_stream_stale') return 'stall'
    return err.code === 'provider_response_timeout' ? 'timeout' : 'retry'
  }
  if (codes.some((code) => code === 'ETIMEDOUT' || /^UND_ERR_\w*TIMEOUT$/.test(code))) return 'timeout'
  const fromProvider = status > 0
    || err.code === 'provider_stream_interrupted'
    || chain.some((e) => e.name === 'AI_APICallError' || e.isRetryable === true || e.isProviderStreamError === true
      || isStreamProviderError?.(e) === true || /^(terminated|fetch failed)$/i.test(String(e.message ?? '').trim()))
    || codes.some((code) => CONNECTION_CODES.has(code) || code.startsWith('UND_ERR_')
      || RETRYABLE_PROVIDER_ERROR_CODES.has(code.toLowerCase()))
    || isRetryableProviderError(err)
  return fromProvider ? 'retry' : 'final'
}

// A provider error event that names a passing fault: a transient status or a documented passing code.
function isTransientProviderEvent(err) {
  const status = getProviderErrorStatusCode(err)
  if (status >= 500 || RESENDABLE_STATUS.has(status)) return true
  return errorChain(err).flatMap((e) => [e.type, e.providerErrorType, e.code, e.data?.error?.code, e.data?.error?.type])
    .some((mark) => RETRYABLE_PROVIDER_ERROR_CODES.has(String(mark ?? '').trim().toLowerCase()))
}

export function createStreamRetryOptions({
  abortSignal = null,
  retries = PROVIDER_POLICY.stream.retries,
  providerId = '',
  modelId = '',
  onProviderWarning = null,
  onAttemptRetry = null,
  isStreamProviderError = null,
} = {}) {
  const policy = PROVIDER_POLICY.stream
  let reconnects = 0
  let timeouts = 0
  let stalls = 0
  let streamErrorsAfterText = 0
  let untypedStreamErrors = 0
  let offlineSince = 0
  let lastKind = 'retry'
  let waiting = false
  return {
    abortSignal,
    // The provider answered, or no more attempts follow: the reconnect notice goes away.
    settled: () => {
      if (!waiting) return
      waiting = false
      onProviderWarning({ type: 'info', text: 'Reconnect wait ended', meta: { noticeType: 'provider_retry', ended: true, providerId, modelId } })
    },
    // The budgets below bound the attempts; waiting for the network can take many short tries.
    retries: retries > 0 ? Number.MAX_SAFE_INTEGER : 0,
    delayFor: (attempt) => (attempt <= policy.quickRetries ? policy.quickDelayMs : policy.slowDelayMs),
    onRetry: ({ delayMs }) => {
      onAttemptRetry?.({ attempt: reconnects, delayMs })
      if (typeof onProviderWarning !== 'function') return
      waiting = true
      const seconds = Math.ceil(delayMs / 1000)
      const offline = lastKind === 'offline'
      onProviderWarning({
        type: 'info',
        text: offline
          ? `No network. Retrying in ${seconds} s`
          : `Reconnecting in ${seconds} s (attempt ${reconnects} of ${retries})`,
        meta: {
          noticeType: 'provider_retry', seconds, attempt: reconnects, attempts: retries,
          retryAt: Date.now() + delayMs, providerId, modelId, ...(offline ? { offline: true } : {}),
        },
      })
    },
    // A stalled or dropped step reconnects even after it showed reasoning: that part is kept, and the next
    // attempt's reasoning follows it. A step that already streamed answer text fails instead of repeating it,
    // except after a provider error event: that reconnects once, keeping the shown text, because the
    // error can come from what the model wrote (a tool call the server could not parse).
    retryableFn: (err) => {
      if (retries <= 0 || abortSignal?.aborted || String(err?.name ?? '').toLowerCase() === 'aborterror'
        || String(err?.code ?? '').toUpperCase() === 'ABORT_ERR') return false
      const kind = classifyStreamFailure(err, { providerId, isStreamProviderError })
      if (kind === 'final') return false
      const event = isStreamProviderError?.(err) === true || err?.isProviderStreamError === true
      if (err?.partialAssistantText) {
        if (!event || ++streamErrorsAfterText > policy.streamErrorReconnects) return false
      } else if (event && !isTransientProviderEvent(err) && ++untypedStreamErrors > policy.streamErrorReconnects) {
        return false
      }
      lastKind = kind
      if (kind === 'offline') {
        offlineSince ||= Date.now()
        return Date.now() - offlineSince < policy.offlineBudgetMs
      }
      if (kind === 'stall' && ++stalls > policy.stallReconnects) return false
      if (kind === 'timeout' && ++timeouts > policy.timeoutReconnects) return false
      return ++reconnects <= retries
    },
  }
}

export function isProviderStreamStaleError(errorLike = null) {
  if (!errorLike || typeof errorLike !== 'object') return false
  if (errorLike.streamStale === true) return true
  return String(errorLike.code || '').trim().toLowerCase() === 'provider_stream_stale'
}

export function createProgressTimeoutMonitor({
  timeoutMs = 0,
  initialTimeoutMs = timeoutMs,
  buildError = null,
  schedulerGraceMs = null,
} = {}) {
  const normalizedTimeoutMs = Math.max(0, Math.round(Number(timeoutMs || 0) || 0))
  const normalizedInitialTimeoutMs = Math.max(0, Math.round(Number(initialTimeoutMs) || normalizedTimeoutMs))
  const normalizedSchedulerGraceMs = normalizedTimeoutMs > 0
    ? (() => {
        const requestedGraceMs = Number(schedulerGraceMs)
        if (Number.isFinite(requestedGraceMs) && requestedGraceMs > 0) {
          return Math.max(0, Math.round(requestedGraceMs))
        }
        return Math.min(250, Math.max(25, Math.round(normalizedTimeoutMs * 0.1)))
      })()
    : 0
  const controller = normalizedTimeoutMs > 0 ? new AbortController() : null
  let timeoutHandle = null
  let timedOut = false
  let timeoutError = null
  let timeoutDeadlineAt = 0
  let activeTimeoutMs = normalizedTimeoutMs
  let started = false

  const clear = () => {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle)
      timeoutHandle = null
    }
  }

  const scheduleTimeout = () => {
    if (!controller || timedOut || timeoutDeadlineAt <= 0) return
    const remainingMs = Math.max(0, timeoutDeadlineAt - Date.now())
    timeoutHandle = setTimeout(triggerTimeout, remainingMs)
    timeoutHandle?.unref?.()
  }

  const triggerTimeout = (error = null) => {
    if (!controller || timedOut) return
    if (timeoutDeadlineAt > Date.now()) {
      clear()
      scheduleTimeout()
      return
    }
    timedOut = true
    clear()
    timeoutError = error || (typeof buildError === 'function'
      ? buildError({ timeoutMs: activeTimeoutMs })
      : createProviderStreamStaleError({ timeoutMs: activeTimeoutMs }))
    try {
      controller.abort(timeoutError)
    } catch {
      controller.abort()
    }
  }

  const arm = (windowMs) => {
    if (!controller || timedOut) return
    started = true
    activeTimeoutMs = windowMs
    timeoutDeadlineAt = Date.now() + windowMs + normalizedSchedulerGraceMs
    clear()
    scheduleTimeout()
  }

  return {
    signal: controller?.signal,
    clear,
    dispose: clear,
    // Starting the request is not evidence that the provider has made progress.
    start: () => { if (!started) arm(normalizedInitialTimeoutMs) },
    markProgress: () => arm(normalizedTimeoutMs),
    // Ends the attempt now, as a stale stream, for a stream that is plainly not progressing;
    // `error` replaces the idle-time error when the cause is known.
    expire: (error = null) => {
      if (!controller || timedOut) return
      started = true
      timeoutDeadlineAt = Date.now()
      clear()
      triggerTimeout(error)
    },
    timedOut: () => timedOut,
    error: () => timeoutError,
  }
}

export async function fetchJsonWithPolicy(url, init = {}, policy = PROVIDER_POLICY.modelFetch) {
  return withRetry(async () => {
    const signal = buildTimeoutSignal(policy.timeoutMs, init.signal)
    const res = await fetch(url, {
      ...init,
      signal,
    })
    if (!res.ok) {
      const err = new Error(`Model fetch failed: ${res.status}`)
      err.statusCode = res.status
      throw err
    }
    return res.json()
  }, {
    retries: policy.retries,
    baseDelayMs: policy.baseDelayMs,
    maxDelayMs: policy.maxDelayMs,
  })
}

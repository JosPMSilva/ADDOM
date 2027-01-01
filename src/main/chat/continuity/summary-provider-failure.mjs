import { isLocalInvalidPromptError } from '../../api-clients/provider-policy.mjs'
import { resolveOpenAIPlanLimitError } from '../../openai-plan/openai-plan-limit-error.mjs'

// Typed provider metadata only. Never classify billing/auth/network from prose.
export function summaryProviderFailure(error) {
  if (isLocalInvalidPromptError(error)) return { category: 'local_invalid_request', status: null }
  // A used-up plan does not come back within a retry, and the user can switch account or model.
  const planLimit = resolveOpenAIPlanLimitError(error)
  if (planLimit) return { category: 'quota', status: null, accountPlanLimit: true, resetHint: planLimit.resetHint }
  const failures = []
  for (let current = error, depth = 0; current && depth < 5; current = current.cause || current.lastError, depth++) {
    const detail = current.data?.error || current.error || {}
    const rawCode = detail.openaiErrorInfo || detail.code || detail.type || current.code || current.reason
    const code = typeof rawCode === 'string' ? rawCode.toLowerCase().replace(/[_-]/g, '') : ''
    const status = Number(current.statusCode || current.status || detail.status) || null
    let category = null
    if (['insufficientquota', 'usagelimitexceeded', 'usagelimitreached'].includes(code)) category = 'quota'
    else if (['billinghardlimitreached', 'billingnotactive', 'creditsexhausted'].includes(code) || status === 402) category = 'billing'
    else if (['invalidapikey', 'authenticationerror', 'unauthorized', 'credentialsunavailable'].includes(code) || status === 401 || status === 403) category = 'auth'
    else if (['ratelimitexceeded', 'ratelimiterror', 'toomanyrequests'].includes(code) || status === 429) category = 'rate_limit'
    else if (['econnreset', 'econnrefused', 'etimedout', 'enotfound', 'eaiagain', 'networkerror'].includes(code)) category = 'network'
    if (category) failures.push({ category, status })
  }
  // A wrapper's HTTP 429 must not hide a typed exhausted-quota cause.
  const failure = failures.find(f => ['quota', 'billing', 'auth'].includes(f.category)) || failures[0] || { category: 'provider', status: null }
  const retryAfterMs = typedRetryAfterMs(error)
  return { ...failure, ...(failure.category === 'rate_limit' && retryAfterMs > 0 ? { retryAfterMs } : {}) }
}

function typedRetryAfterMs(error) {
  let delay = 0
  for (let current = error, depth = 0; current && depth < 5; current = current.cause || current.lastError, depth++) {
    for (const [value, scale] of [[current.retryAfterMs, 1], [current.retryAfterSeconds, 1000]]) {
      const n = Number(value)
      if (Number.isFinite(n) && n > 0) delay = Math.max(delay, n * scale)
    }
    const headers = current.responseHeaders || current.response?.headers
    const get = name => typeof headers?.get === 'function' ? headers.get(name)
      : Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1]
    const value = get('retry-after')
    const seconds = value == null ? NaN : Number(value)
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
    if (Number.isFinite(ms) && ms > 0) delay = Math.max(delay, ms)
  }
  // Preserve the provider's delay as typed data. The caller decides whether a
  // short quiet wait is appropriate or a long delay needs the user's choice.
  return Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(delay))
}

// Requests on the ChatGPT plan route (token sharing). The Responses API is the same as with an API
// key, with these rules, each confirmed against the live service:
// - the bearer is a plan access token, renewed before use;
// - responses are never stored, so encrypted reasoning is asked for and replayed by ADDOM;
// - fields the plan route rejects (400 "Unsupported parameter") are left out;
// - `session-id` carries the prompt cache key, which the backend uses for cache affinity.
import { getOpenAIPlanAuthService } from './openai-plan-auth-service.mjs'
import { createOpenAIPlanResponseError } from './openai-plan-errors.mjs'

// Each of these returned 400 on the plan route.
const REJECTED_FIELDS = [
  'temperature', 'top_p', 'metadata', 'truncation', 'user', 'safety_identifier', 'previous_response_id',
  'conversation', 'background', 'prompt_cache_options', 'prompt_cache_retention', 'context_management',
]
const ENCRYPTED_REASONING = 'reasoning.encrypted_content'

function headerRecord(headers) {
  if (!headers) return {}
  if (typeof Headers !== 'undefined' && headers instanceof Headers) return Object.fromEntries(headers.entries())
  if (Array.isArray(headers)) return Object.fromEntries(headers)
  return { ...headers }
}

function withoutAuthorization(headers) {
  const next = {}
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'authorization') next[name] = value
  }
  return next
}

const hasBreakpoint = (item) => Array.isArray(item?.content)
  && item.content.some((part) => part && typeof part === 'object' && 'prompt_cache_breakpoint' in part)

// The Responses body as the plan route accepts it. Returns the same object when nothing changes.
export function applyOpenAIPlanRequestRules(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('input' in body)) return body
  const next = { ...body }
  for (const field of REJECTED_FIELDS) delete next[field]
  // The plan lists Fast as "priority"; it rejects flex and auto.
  if (next.service_tier !== undefined && !['default', 'priority'].includes(next.service_tier)) delete next.service_tier
  next.store = false
  const include = Array.isArray(next.include) ? next.include : []
  if (!include.includes(ENCRYPTED_REASONING)) next.include = [...include, ENCRYPTED_REASONING]
  // Explicit cache breakpoints on input parts are rejected too; the plan caches by prefix and session-id.
  if (Array.isArray(next.input) && next.input.some(hasBreakpoint)) {
    next.input = next.input.map((item) => (hasBreakpoint(item) ? {
      ...item,
      content: item.content.map((part) => {
        if (!part || typeof part !== 'object' || !('prompt_cache_breakpoint' in part)) return part
        const plain = { ...part }
        delete plain.prompt_cache_breakpoint
        return plain
      }),
    } : item))
  }
  if (next.reasoning && typeof next.reasoning === 'object' && 'mode' in next.reasoning) {
    next.reasoning = { ...next.reasoning }
    delete next.reasoning.mode
  }
  return next
}

export function createOpenAIPlanFetch(baseFetch = globalThis.fetch, {
  getAccessToken = () => getOpenAIPlanAuthService().getAccessToken(),
} = {}) {
  return async (input, init = {}) => {
    const { accessToken } = await getAccessToken()
    const headers = withoutAuthorization(headerRecord(init?.headers))
    headers.Authorization = `Bearer ${accessToken}`
    let body = init?.body
    let modelId = ''
    let controls = ''
    if (typeof body === 'string' && body.trim()) {
      let parsed = null
      try {
        parsed = JSON.parse(body)
      } catch {
        parsed = null
      }
      const ruled = applyOpenAIPlanRequestRules(parsed)
      modelId = String(ruled?.model || '')
      controls = describeRequestControls(ruled)
      if (ruled && ruled !== parsed) body = JSON.stringify(ruled)
      const cacheKey = String(ruled?.prompt_cache_key || '').trim()
      if (cacheKey) headers['session-id'] = cacheKey
    }
    const response = await baseFetch(input, { ...init, headers, body })
    void logPlanRequest(input, init?.method, response, controls)
    if (response.ok) return response
    // Plan errors leave here with ADDOM's message: the lasting ones stop the turn, the passing ones reconnect
    // (provider-policy.mjs), after the server's Retry-After when it sends one.
    const planError = createOpenAIPlanResponseError({ status: response.status, bodyText: await response.clone().text(), modelId,
      retryAfter: response.headers?.get?.('retry-after') || '' })
    if (planError) throw planError
    return response
  }
}

// The settings a request carries, for the log: model, effort, summary, verbosity and tier.
function describeRequestControls(body) {
  if (!body || typeof body !== 'object') return ''
  return [
    ['model', body.model],
    ['effort', body.reasoning?.effort],
    ['summary', body.reasoning?.summary],
    ['verbosity', body.text?.verbosity],
    ['tier', body.service_tier],
  ].filter(([, value]) => value).map(([key, value]) => `${key}=${value}`).join(' ')
}

// One line per plan request: path, status, request id and the request's settings, plus the error
// text when it failed. Never the token, the input or the instructions.
async function logPlanRequest(input, method = 'GET', response, controls = '') {
  try {
    const path = new URL(typeof input === 'string' ? input : input?.url || String(input)).pathname
    const requestId = response?.headers?.get?.('x-oai-request-id') || ''
    let detail = ''
    if (response && !response.ok) {
      const text = await response.clone().text()
      let parsed = null
      try { parsed = JSON.parse(text) } catch { parsed = null }
      detail = String(parsed?.error?.message || parsed?.detail || text || '').slice(0, 300)
    }
    console.info(`[openai-plan] ${String(method || 'GET').toUpperCase()} ${path} -> ${response?.status}${requestId ? ` ${requestId}` : ''}${controls ? ` [${controls}]` : ''}${detail ? ` ${detail}` : ''}`)
  } catch {
    // Logging never affects the request.
  }
}

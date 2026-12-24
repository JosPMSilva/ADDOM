import { PROVIDER_POLICY, combineSignals } from './provider-policy.mjs'
import { createProviderCredentialFingerprint } from './provider-credential-fingerprint.mjs'

// Provider token-count endpoints. A count takes the exact request body the
// route's adapter would send (captured, never sent) and posts it once to the
// provider's counter with the same auth headers. It never retries and never
// throws: anything but a clean count reports unavailable with a reason.
export const PROVIDER_COUNT_METHODS = Object.freeze({
  anthropic: 'anthropic_count_tokens',
  openai: 'openai_responses_input_tokens',
  gemini: 'gemini_count_tokens',
})
// OpenAI documents the count as the input of the same request. Anthropic and
// Gemini document theirs as estimates.
const EXACTNESS = Object.freeze({ anthropic: 'provider_estimate', openai: 'exact', gemini: 'provider_estimate' })

const clean = value => String(value || '').trim().toLowerCase()

export function providerCountSupport({ providerId = '', authMethod = 'api_key', providerOwned = false } = {}) {
  const id = clean(providerId)
  const method = PROVIDER_COUNT_METHODS[id]
  if (!method) return { supported: false, reason: 'unsupported' }
  if (clean(authMethod || 'api_key') !== 'api_key') return { supported: false, reason: 'unsupported' }
  if (providerOwned) return { supported: false, reason: 'unsupported' }
  return { supported: true, method, exactness: EXACTNESS[id] }
}

const cooldowns = new Map()
const cooldownKey = ({ providerId, model, apiKey }) =>
  `${clean(providerId)}\n${String(model || '').trim()}\n${createProviderCredentialFingerprint(providerId, apiKey)}`

export function resetProviderCountCooldownsForTests() {
  cooldowns.clear()
}

const pick = (body, keys) => Object.fromEntries(keys.filter(key => body?.[key] !== undefined).map(key => [key, body[key]]))
const headerOf = (headers, name) => {
  const wanted = name.toLowerCase()
  const entry = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === wanted)
  return entry ? String(entry[1]) : ''
}
const copyHeaders = (headers, names) => Object.fromEntries([['content-type', 'application/json'],
  ...names.map(name => [name, headerOf(headers, name)]).filter(([, value]) => value)])
const unsupported = reason => ({ unsupported: reason })

function urlWithPath(captured, from, to) {
  let url
  try { url = new URL(captured.url) } catch { return null }
  if (!url.pathname.endsWith(from)) return null
  url.pathname = url.pathname.slice(0, -from.length) + to
  url.search = ''
  return url.toString()
}

const ANTHROPIC_FIELDS = ['model', 'messages', 'system', 'tools', 'tool_choice', 'thinking']
const remoteSource = block => block && typeof block === 'object' && ['url', 'file'].includes(block.source?.type)
function anthropicRemoteContent(messages = []) {
  const visit = value => Array.isArray(value) ? value.some(visit)
    : value && typeof value === 'object' && (['image', 'document'].includes(value.type) && remoteSource(value)
      || Object.values(value).some(child => child && typeof child === 'object' && visit(child)))
  return visit(messages)
}

export function anthropicCountRequest(captured) {
  const body = captured?.body
  if (!body || !Array.isArray(body.messages)) return unsupported('capture_failed')
  // Server tools run on the provider side; their definitions are not plain
  // client tools and the counter does not take them all.
  if ((body.tools || []).some(tool => tool?.type && tool.type !== 'custom')) return unsupported('unsupported_content')
  if (body.mcp_servers) return unsupported('unsupported_content')
  if (anthropicRemoteContent(body.messages) || anthropicRemoteContent(body.system)) return unsupported('unsupported_content')
  const url = urlWithPath(captured, '/messages', '/messages/count_tokens')
  if (!url) return unsupported('capture_failed')
  return { url, headers: copyHeaders(captured.headers, ['x-api-key', 'authorization', 'anthropic-version', 'anthropic-beta']),
    body: pick(body, ANTHROPIC_FIELDS), read: json => json?.input_tokens }
}

const OPENAI_FIELDS = ['model', 'input', 'instructions', 'tools', 'tool_choice', 'parallel_tool_calls', 'reasoning', 'text', 'truncation']
export function openaiCountRequest(captured) {
  const body = captured?.body
  if (!body || body.input === undefined) return unsupported('capture_failed')
  // A continuation of a provider-held response counts the provider's state, not this body.
  if (body.previous_response_id || body.conversation) return unsupported('unsupported')
  const url = urlWithPath(captured, '/responses', '/responses/input_tokens')
  if (!url) return unsupported('capture_failed')
  return { url, headers: copyHeaders(captured.headers, ['authorization', 'openai-organization', 'openai-project']),
    body: pick(body, OPENAI_FIELDS), read: json => json?.input_tokens }
}

// Generation settings, including any thinking config, are left out.
export function geminiCountRequest(captured) {
  const body = captured?.body
  if (!body || !Array.isArray(body.contents)) return unsupported('capture_failed')
  let url
  try { url = new URL(captured.url) } catch { return unsupported('capture_failed') }
  const match = url.pathname.match(/\/models\/([^/:]+):(?:stream)?[Gg]enerateContent$/)
  if (!match) return unsupported('capture_failed')
  url.pathname = url.pathname.slice(0, match.index) + `/models/${match[1]}:countTokens`
  url.search = ''
  return { url: url.toString(), headers: copyHeaders(captured.headers, ['x-goog-api-key']),
    body: { generateContentRequest: { model: `models/${decodeURIComponent(match[1])}`,
      ...pick(body, ['contents', 'systemInstruction', 'tools', 'toolConfig']) } },
    read: json => json?.totalTokens }
}

const COUNT_REQUESTS = Object.freeze({ anthropic: anthropicCountRequest, openai: openaiCountRequest, gemini: geminiCountRequest })

// A rate limit backs off for the advertised time. A missing endpoint (a proxy
// base URL) or an Anthropic beta header the counter rejects would fail the same
// way every round, so those back off too.
function cooldownFor(response, countRequest, policy) {
  const status = response.status
  if (status === 429 || status === 529) {
    const seconds = Number(response.headers?.get?.('retry-after'))
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : policy.cooldownMs
  }
  if (status === 404) return policy.cooldownMs
  if (status === 400 && headerOf(countRequest.headers, 'anthropic-beta')) return policy.cooldownMs
  return 0
}

const abortError = (name, message) => Object.assign(new Error(message), { name })

export async function countProviderRequestTokens({ providerId = '', model = '', authMethod = 'api_key', apiKey = '', request = null,
  providerOwned = false, abortSignal = null, fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = PROVIDER_POLICY.tokenCount.timeoutMs } = {}) {
  const policy = PROVIDER_POLICY.tokenCount
  const support = providerCountSupport({ providerId, authMethod, providerOwned })
  if (!support.supported) return { status: 'unavailable', reason: support.reason }
  const key = cooldownKey({ providerId, model, apiKey })
  if ((cooldowns.get(key) || 0) > now()) return { status: 'unavailable', reason: 'cooldown' }
  if (abortSignal?.aborted) return { status: 'unavailable', reason: 'aborted' }
  if (!request) return { status: 'unavailable', reason: 'capture_failed' }
  let countRequest
  try { countRequest = COUNT_REQUESTS[clean(providerId)](request) } catch { return { status: 'unavailable', reason: 'capture_failed' } }
  if (countRequest.unsupported) return { status: 'unavailable', reason: countRequest.unsupported }

  const startedAt = now()
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(abortError('TimeoutError', 'Token count timed out.')), Math.max(1, timeoutMs))
  const signal = combineSignals(abortSignal, deadline.signal)
  // The deadline holds even when a transport ignores the signal.
  const stopped = new Promise((_, reject) => {
    const stop = () => reject(signal.reason || abortError('AbortError', 'Token count aborted.'))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
  })
  stopped.catch(() => {})
  try {
    // The request carries the API key, so a redirect is never followed: a 3xx
    // to another origin would receive the key. It fails as a transport error.
    const response = await Promise.race([fetchImpl(countRequest.url, { method: 'POST', headers: countRequest.headers,
      body: JSON.stringify(countRequest.body), signal, redirect: 'error' }), stopped])
    if (!response?.ok) {
      const wait = response ? cooldownFor(response, countRequest, policy) : 0
      if (wait > 0) cooldowns.set(key, now() + wait)
      return { status: 'unavailable', reason: `http_${response?.status ?? 'error'}` }
    }
    const json = await Promise.race([response.json(), stopped])
    const tokens = Number(countRequest.read(json))
    if (!Number.isSafeInteger(tokens) || tokens <= 0) return { status: 'unavailable', reason: 'invalid_response' }
    return { status: 'counted', tokens, method: support.method, exactness: support.exactness, latencyMs: Math.max(0, now() - startedAt) }
  } catch (error) {
    if (abortSignal?.aborted) return { status: 'unavailable', reason: 'aborted' }
    if (deadline.signal.aborted) return { status: 'unavailable', reason: 'timeout' }
    return { status: 'unavailable', reason: error instanceof SyntaxError ? 'invalid_response' : 'http_error' }
  } finally {
    clearTimeout(timer)
  }
}

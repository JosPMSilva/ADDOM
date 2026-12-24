import { getRegistryProvider } from '../../src/common/api-clients/model-registry.mjs'
import { OPENROUTER_SUPPORTED_ROUTE_IDS } from '../../src/common/api-clients/openrouter-compatibility-data.mjs'

export const LIVE_SMOKE_REMOTE_PROVIDER_IDS = Object.freeze([
  'openai',
  'anthropic',
  'gemini',
  'moonshot',
  'grok',
  'groq',
  'mistral',
  'deepseek',
  'perplexity',
  'openrouter',
])

const PROVIDER_ENV_KEYS = Object.freeze({
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
  moonshot: ['MOONSHOT_API_KEY'],
  grok: ['XAI_API_KEY'],
  groq: ['GROQ_API_KEY'],
  mistral: ['MISTRAL_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY'],
  perplexity: ['PERPLEXITY_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
})

function normalizeProviderId(value = '') {
  return String(value || '').trim().toLowerCase()
}

function trimString(value = '') {
  return String(value || '').trim()
}

function parseBooleanFlag(value = '') {
  const normalized = trimString(value).toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes'
}

export function isLiveSmokeEnabled(env = process.env) {
  return parseBooleanFlag(env?.ADDOM_LIVE_SMOKE)
}

export function isLiveSmokeStreamEnabled(env = process.env) {
  return parseBooleanFlag(env?.ADDOM_LIVE_SMOKE_STREAM)
}

export function isLiveSmokeExecutionContractEnabled(env = process.env) {
  return parseBooleanFlag(env?.ADDOM_LIVE_SMOKE_EXECUTION_CONTRACT)
}

export function createLiveSmokeExecutionContractRecorder({ now = () => Date.now() } = {}) {
  const events = []
  return {
    record(kind = '', detail = {}) {
      events.push({
        ...detail,
        kind: trimString(kind),
        at: Number(now()) || Date.now(),
        sequence: events.length + 1,
      })
    },
    snapshot() {
      return events.map((event) => ({ ...event }))
    },
  }
}

export function validateLiveSmokeExecutionContract(events = [], { supportsReasoning = true } = {}) {
  const list = Array.isArray(events) ? events : []
  const errors = []
  const terminalEvents = list.filter((event) => event?.kind === 'terminal')
  if (terminalEvents.length !== 1) errors.push(`Expected one terminal event, received ${terminalEvents.length}.`)

  for (let index = 1; index < list.length; index += 1) {
    if (Number(list[index]?.at || 0) < Number(list[index - 1]?.at || 0)) {
      errors.push('Execution contract timestamps are out of order.')
      break
    }
  }

  const reasoningEvents = list.filter((event) => event?.kind === 'reasoning')
  if (!supportsReasoning && reasoningEvents.length > 0) {
    errors.push('Profiles without reasoning must not synthesize reasoning.')
  }
  const terminalSequence = Number(terminalEvents[0]?.sequence || Number.POSITIVE_INFINITY)
  if (reasoningEvents.some((event) => Number(event?.sequence || 0) >= terminalSequence)) {
    errors.push('Reasoning must arrive before the terminal event.')
  }

  const startedSessions = new Set(list
    .filter((event) => event?.kind === 'tool_started')
    .map((event) => trimString(event?.sessionId))
    .filter(Boolean))
  const closedSessions = new Set(list
    .filter((event) => event?.kind === 'tool_result' || event?.kind === 'tool_interrupted')
    .map((event) => trimString(event?.sessionId))
    .filter(Boolean))
  for (const sessionId of startedSessions) {
    if (!closedSessions.has(sessionId)) errors.push(`Tool session ${sessionId} did not terminate or interrupt.`)
  }

  return { valid: errors.length === 0, errors }
}

export function parseLiveSmokeProviderSelection(env = process.env) {
  const raw = trimString(env?.ADDOM_LIVE_SMOKE_PROVIDERS)
  if (!raw) return []
  const seen = new Set()
  const selected = []
  for (const entry of raw.split(',')) {
    const providerId = normalizeProviderId(entry)
    if (!providerId || seen.has(providerId)) continue
    seen.add(providerId)
    selected.push(providerId)
  }
  return selected
}

export function resolveLiveSmokeApiKey(providerId = '', env = process.env) {
  const normalizedProviderId = normalizeProviderId(providerId)
  const explicitEnvKey = trimString(env?.[`ADDOM_LIVE_SMOKE_${normalizedProviderId.toUpperCase()}_API_KEY`])
  if (explicitEnvKey) {
    return {
      apiKey: explicitEnvKey,
      source: `ADDOM_LIVE_SMOKE_${normalizedProviderId.toUpperCase()}_API_KEY`,
    }
  }

  for (const envKey of PROVIDER_ENV_KEYS[normalizedProviderId] || []) {
    const value = trimString(env?.[envKey])
    if (!value) continue
    return {
      apiKey: value,
      source: envKey,
    }
  }

  return {
    apiKey: '',
    source: '',
  }
}

export function resolveLiveSmokeModelId(providerId = '', env = process.env) {
  const normalizedProviderId = normalizeProviderId(providerId)
  const override = trimString(env?.[`ADDOM_LIVE_SMOKE_${normalizedProviderId.toUpperCase()}_MODEL`])
  if (override) return override
  const provider = getRegistryProvider(normalizedProviderId)
  return trimString(provider?.defaultModel)
}

function parseCommaSeparatedValues(value = '') {
  const raw = trimString(value)
  if (!raw) return []
  const seen = new Set()
  const values = []
  for (const entry of raw.split(',')) {
    const trimmed = trimString(entry)
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    values.push(trimmed)
  }
  return values
}

export function resolveOpenRouterSmokeModelIds(env = process.env) {
  const allowlist = parseCommaSeparatedValues(env?.ADDOM_LIVE_SMOKE_OPENROUTER_MODELS)
  if (allowlist.length > 0) return allowlist

  const scope = trimString(env?.ADDOM_LIVE_SMOKE_OPENROUTER_SCOPE).toLowerCase()
  if (scope === 'default') {
    const defaultModel = resolveLiveSmokeModelId('openrouter', env)
    return defaultModel ? [defaultModel] : []
  }
  return [...OPENROUTER_SUPPORTED_ROUTE_IDS]
}

export function resolveLiveSmokeTimeoutMs(env = process.env) {
  const raw = Number(env?.ADDOM_LIVE_SMOKE_TIMEOUT_MS)
  if (!Number.isFinite(raw) || raw <= 0) return 60_000
  return Math.max(10_000, Math.round(raw))
}

export function buildLiveSmokeCases(env = process.env) {
  const enabled = isLiveSmokeEnabled(env)
  const selectedProviders = parseLiveSmokeProviderSelection(env)
  const selectedProviderSet = new Set(selectedProviders)

  return LIVE_SMOKE_REMOTE_PROVIDER_IDS.flatMap((providerId) => {
    const apiKeyResolution = resolveLiveSmokeApiKey(providerId, env)
    const selected = selectedProviderSet.size === 0 || selectedProviderSet.has(providerId)
    const configured = !!apiKeyResolution.apiKey
    const modelIds = providerId === 'openrouter'
      ? resolveOpenRouterSmokeModelIds(env)
      : [resolveLiveSmokeModelId(providerId, env)].filter(Boolean)
    const run = enabled && selected && configured && modelIds.length > 0

    let skipReason = ''
    if (!enabled) skipReason = 'ADDOM_LIVE_SMOKE is not enabled.'
    else if (!selected) skipReason = `Provider ${providerId} was not selected in ADDOM_LIVE_SMOKE_PROVIDERS.`
    else if (!configured) skipReason = `No API key found for ${providerId}.`
    else if (modelIds.length === 0) skipReason = `No smoke model is configured for ${providerId}.`

    if (!run) {
      return [{
        providerId,
        modelId: modelIds[0] || '',
        apiKey: apiKeyResolution.apiKey,
        apiKeySource: apiKeyResolution.source,
        run,
        skipReason,
      }]
    }

    return modelIds.map((modelId) => ({
      providerId,
      modelId,
      apiKey: apiKeyResolution.apiKey,
      apiKeySource: apiKeyResolution.source,
      run: true,
      skipReason: '',
    }))
  })
}

// The smoke request stays minimal: it proves each route answers, nothing more.
export function buildLiveSmokeRequest() {
  return {
    messages: [{ role: 'user', content: 'Reply with exactly ADDOM_LIVE_SMOKE_OK and nothing else.' }],
    providerRuntimeSettings: null,
  }
}

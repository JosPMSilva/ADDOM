import { resolveOpenAIFinalAnswerText } from './openai-final-answer-text.mjs'
import { applyOpenAITurnInstructions } from './openai-turn-instructions.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import crypto from 'node:crypto'
// The OpenAI SDK loads when this path first runs, not at startup (utils/lazy-require.mjs).
import { lazyRequire } from '../utils/lazy-require.mjs'
const loadOpenAI = lazyRequire('openai')
import { normalizeUsage } from './ai-provider-stream-utils.mjs'
import { withWebSearchCalls } from './web-search-usage.mjs'
import {
  normalizeOpenAIProviderRuntimeSettings,
  resolveOpenAIBaseUrl,
} from '../../common/api-clients/openai-runtime-types.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import {
  createOpenAIExecutionAuthError,
  resolveOpenAIExecutionAuth,
} from './openai-execution-auth.mjs'

let openAIBackgroundPollIntervalMs = 1000
let openAIBackgroundMaxWaitMs = 10 * 60 * 1000
const TERMINAL_RESPONSE_STATUSES = new Set(['completed', 'failed', 'cancelled', 'incomplete'])
const OPENAI_PROMPT_CACHE_KEY_MAX_LENGTH = 64

let openAIBackgroundClientFactory = null

function normalizeId(value = '') {
  return String(value || '').trim()
}

function resolveBackgroundAuthMethod(apiKey = '') {
  const auth = resolveOpenAIExecutionAuth({ apiKey })
  return normalizeId(auth?.authMethod).toLowerCase() === 'chatgpt_plan' ? 'chatgpt_plan' : 'api_key'
}

function normalizeOpenAIPromptCacheKey(value = '') {
  const normalized = normalizeId(value)
  if (!normalized) return ''
  if (normalized.length <= OPENAI_PROMPT_CACHE_KEY_MAX_LENGTH) return normalized
  return `addom:openai:ck:${crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 40)}`
}

function createAbortError(message = 'OpenAI background response aborted.') {
  const error = new Error(message)
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  return error
}

function normalizeResponseStatus(value = '') {
  return normalizeId(value).toLowerCase()
}

function isTerminalResponseStatus(value = '') {
  return TERMINAL_RESPONSE_STATUSES.has(normalizeResponseStatus(value))
}

function buildOpenAIBackgroundClient(apiKey = '') {
  const auth = resolveOpenAIExecutionAuth({ apiKey })
  const authMethod = normalizeId(auth.authMethod).toLowerCase()
  if (typeof openAIBackgroundClientFactory === 'function' && auth.ok !== true) {
    return openAIBackgroundClientFactory({
      apiKey: normalizeId(apiKey),
      baseURL: resolveOpenAIBaseUrl(),
      authMethod: authMethod || 'api_key',
      auth,
    })
  }
  if (auth.ok !== true) {
    throw createOpenAIExecutionAuthError(auth)
  }
  const resolvedApiKey = normalizeId(auth.apiKey)
  if (typeof openAIBackgroundClientFactory === 'function') {
    return openAIBackgroundClientFactory({
      apiKey: resolvedApiKey,
      baseURL: resolveOpenAIBaseUrl(),
    })
  }
  return new (loadOpenAI().OpenAI)({
    apiKey: resolvedApiKey,
    ...(resolveOpenAIBaseUrl() ? { baseURL: resolveOpenAIBaseUrl() } : {}),
  })
}

export function buildOpenAIBackgroundClientForResume(apiKey = '') {
  return buildOpenAIBackgroundClient(apiKey)
}

function flattenBackgroundMessageContent(content) {
  if (typeof content === 'string') {
    return { supported: true, text: content }
  }

  if (!Array.isArray(content)) {
    return { supported: false, text: '', reason: 'unsupported_content_shape' }
  }

  const lines = []
  for (const rawPart of content) {
    const part = rawPart && typeof rawPart === 'object' ? rawPart : {}
    const type = normalizeId(part.type).toLowerCase()

    if (type === 'text' || (!type && typeof part.text === 'string')) {
      const text = String(part.text || '')
      if (text) lines.push(text)
      continue
    }

    if (type === 'reasoning') {
      continue
    }

    return {
      supported: false,
      text: '',
      reason: type ? `unsupported_part_${type}` : 'unsupported_part',
    }
  }

  return {
    supported: true,
    text: lines.join('\n').trim(),
    parts: lines.map(text => ({ type: 'input_text', text })),
  }
}

function convertMessagesToOpenAIBackgroundInput(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  const input = []

  for (const message of rows) {
    const role = normalizeId(message?.role).toLowerCase()
    if (!role) continue
    if (!['system', 'developer', 'user', 'assistant'].includes(role)) {
      return {
        supported: false,
        input: [],
        reason: role === 'tool' ? 'tool_messages_present' : `unsupported_role_${role}`,
      }
    }

    const flattened = flattenBackgroundMessageContent(message?.content)
    if (!flattened.supported) {
      return {
        supported: false,
        input: [],
        reason: `${role}_${flattened.reason}`,
      }
    }

    if (!flattened.text) continue
    input.push({
      role,
      content: role === 'user' && flattened.parts ? flattened.parts : flattened.text,
    })
  }

  if (input.length === 0) {
    return {
      supported: false,
      input: [],
      reason: 'no_supported_messages',
    }
  }

  return {
    supported: true,
    input,
    reason: '',
  }
}

function extractResponseConversationId(response = null) {
  return normalizeId(response?.conversation?.id || response?.conversation_id || '')
}

function extractResponseCachedTokens(response = null) {
  return Number(normalizeUsage(response?.usage || null)?.cachedInputTokens || 0) || 0
}

function normalizeOpenAIBackgroundUsage(rawUsage = null) {
  return normalizeUsage(rawUsage || null)
}

function extractReasoningText(response = null) {
  const output = Array.isArray(response?.output) ? response.output : []
  const lines = []
  for (const item of output) {
    if (normalizeId(item?.type).toLowerCase() !== 'reasoning') continue
    const content = Array.isArray(item?.content) ? item.content : []
    for (const row of content) {
      const text = normalizeId(row?.text)
      if (text) lines.push(text)
    }
    if (lines.length > 0) continue
    const summary = Array.isArray(item?.summary) ? item.summary : []
    for (const row of summary) {
      const text = normalizeId(row?.text)
      if (text) lines.push(text)
    }
  }
  return lines.join('\n').trim()
}

function resolveBackgroundStopReason(response = null) {
  const status = normalizeResponseStatus(response?.status)
  if (status === 'incomplete') {
    const reason = normalizeId(response?.incomplete_details?.reason).toLowerCase()
    if (reason === 'max_output_tokens') return 'length'
    if (reason === 'content_filter') return 'content_filter'
    return 'incomplete'
  }
  if (status === 'cancelled') return 'cancel'
  return 'stop'
}

function extractBackgroundErrorMessage(response = null) {
  const message = normalizeId(response?.error?.message || '')
  if (message) return message
  const status = normalizeResponseStatus(response?.status)
  if (status === 'cancelled') return 'OpenAI background response was cancelled.'
  if (status === 'failed') return 'OpenAI background response failed.'
  return 'OpenAI background response did not complete successfully.'
}

function buildOpenAIBackgroundCreateBody({
  modelId = '',
  input = [],
  openaiOptions = {},
  openAIContext = null,
} = {}) {
  const body = {
    model: String(modelId || '').trim(),
    input,
    background: true,
    store: true,
  }

  if (normalizeId(openaiOptions.previousResponseId)) {
    body.previous_response_id = normalizeId(openaiOptions.previousResponseId)
  } else if (normalizeId(openaiOptions.conversation)) {
    body.conversation = normalizeId(openaiOptions.conversation)
  }

  if (normalizeId(openaiOptions.serviceTier)) {
    body.service_tier = normalizeId(openaiOptions.serviceTier)
  }

  const promptCacheKey = normalizeOpenAIPromptCacheKey(openaiOptions.promptCacheKey)
  if (promptCacheKey) {
    body.prompt_cache_key = promptCacheKey
  }

  if (normalizeId(openaiOptions.promptCacheRetention)) {
    body.prompt_cache_retention = normalizeId(openaiOptions.promptCacheRetention)
  }

  if (openaiOptions.metadata && typeof openaiOptions.metadata === 'object' && !Array.isArray(openaiOptions.metadata)) {
    body.metadata = { ...openaiOptions.metadata }
  }

  if (normalizeId(openaiOptions.reasoningEffort) || normalizeId(openaiOptions.reasoningSummary)) {
    body.reasoning = {
      ...(normalizeId(openaiOptions.reasoningEffort)
        ? { effort: normalizeId(openaiOptions.reasoningEffort) }
        : {}),
      ...(normalizeId(openaiOptions.reasoningSummary)
        ? { summary: normalizeId(openaiOptions.reasoningSummary) }
        : {}),
    }
  }

  if (normalizeId(openaiOptions.textVerbosity)) {
    body.text = {
      verbosity: normalizeId(openaiOptions.textVerbosity),
    }
  }

  return applyOpenAITurnInstructions(body, openAIContext)
}

function buildResponseMeta(response = null) {
  const usageTelemetry = normalizeUsage(response?.usage || null)
  return {
    responseId: normalizeId(response?.id),
    conversationId: extractResponseConversationId(response),
    serviceTier: normalizeId(response?.service_tier),
    modelId: normalizeId(response?.model),
    cachedTokens: Number(usageTelemetry?.cachedInputTokens || extractResponseCachedTokens(response) || 0) || 0,
    ...(usageTelemetry ? { usageTelemetry } : {}),
    background: response?.background === true,
    ...(Number(response?.max_output_tokens) > 0 ? { maxOutputTokens: Number(response.max_output_tokens) } : {}),
    status: normalizeResponseStatus(response?.status),
  }
}

async function waitForBackgroundPollDelay(abortSignal = null) {
  if (abortSignal?.aborted) throw createAbortError()
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, openAIBackgroundPollIntervalMs)

    const onAbort = () => {
      cleanup()
      reject(createAbortError())
    }

    const cleanup = () => {
      clearTimeout(timer)
      abortSignal?.removeEventListener?.('abort', onAbort)
    }

    abortSignal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

export async function cancelOpenAIBackgroundResponse(client, responseId = '') {
  const normalizedResponseId = normalizeId(responseId)
  if (!normalizedResponseId) return
  if (typeof client?.cancelResponse === 'function') {
    try {
      await client.cancelResponse(normalizedResponseId)
    } catch {
      // Best-effort only.
    }
    return
  }
  if (!client?.responses?.cancel) return
  try {
    await client.responses.cancel(normalizedResponseId)
  } catch {
    // Best-effort only.
  }
}

export async function pollOpenAIBackgroundResponseUntilTerminal(client, responseId, abortSignal = null) {
  const startedAt = Date.now()
  const normalizedResponseId = normalizeId(responseId)
  if (!normalizedResponseId) {
    throw new Error('OpenAI background response id is required.')
  }

  while (true) {
    if (abortSignal?.aborted) {
      throw createAbortError()
    }

    const response = await client.responses.retrieve(normalizedResponseId)
    if (isTerminalResponseStatus(response?.status)) {
      return response
    }

    if ((Date.now() - startedAt) >= openAIBackgroundMaxWaitMs) {
      throw new Error(`OpenAI background response timed out before completion (${normalizedResponseId}).`)
    }

    await waitForBackgroundPollDelay(abortSignal)
  }
}

export function resolveOpenAIBackgroundModeEligibility({
  modelId = '',
  runtimeSettings = null,
  messages = [],
  toolCount = 0,
  store = true,
  authMethod = 'api_key',
} = {}) {
  // The plan route rejects background responses.
  if (authMethod === 'chatgpt_plan') return { eligible: false, reason: 'chatgpt_plan', input: [] }
  const settings = normalizeOpenAIProviderRuntimeSettings(runtimeSettings || {})
  if (settings.enableBackgroundMode !== true) {
    return { eligible: false, reason: 'disabled', input: [] }
  }

  const adapterProfile = resolveProviderModelAdapter('openai', modelId, { authMethod })
  const support = adapterProfile?.openaiRuntimeSupport
  if (support?.supportsBackgroundMode !== true) {
    return { eligible: false, reason: 'unsupported_model', input: [] }
  }

  if (store !== true) {
    return { eligible: false, reason: 'store_disabled', input: [] }
  }

  if (Number(toolCount || 0) > 0) {
    return { eligible: false, reason: 'tools_present', input: [] }
  }

  const converted = convertMessagesToOpenAIBackgroundInput(messages)
  if (!converted.supported) {
    return { eligible: false, reason: converted.reason || 'unsupported_messages', input: [] }
  }

  return {
    eligible: true,
    reason: '',
    input: converted.input,
  }
}

export async function startOpenAIBackgroundResponse({
  maxOutputTokens = null,
  apiKey = '',
  modelId = '',
  messages = [],
  runtimeSettings = null,
  openaiOptions = {},
  requestContext = {},
} = {}) {
  const authMethod = resolveBackgroundAuthMethod(apiKey)
  const eligibility = resolveOpenAIBackgroundModeEligibility({
    modelId,
    runtimeSettings,
    messages,
    toolCount: 0,
    store: openaiOptions?.store === true,
    authMethod,
  })
  if (eligibility.eligible !== true) {
    throw new Error(`OpenAI background mode is unavailable: ${String(eligibility.reason || 'unsupported').trim()}`)
  }

  const client = buildOpenAIBackgroundClient(apiKey)
  const createBody = buildOpenAIBackgroundCreateBody({
    modelId,
    input: eligibility.input,
    openaiOptions,
    openAIContext: requestContext?.openai,
  })
  const outputCap = resolveProviderModelTransform({ providerId: 'openai', modelId }).resolveInvocationConfig({
    runtimeSettings, requestContext, requestedMaxOutputTokens: maxOutputTokens,
  }).maxOutputTokens
  if (outputCap > 0) createBody.max_output_tokens = outputCap

  const response = await client.responses.create(createBody)
  return {
    client,
    response,
    providerResponseMeta: { ...buildResponseMeta(response), maxOutputTokens: outputCap },
  }
}

export function buildOpenAIBackgroundResponsePayload(response = null) {
  const status = normalizeResponseStatus(response?.status)
  if (status === 'failed' || status === 'cancelled') {
    throw new Error(extractBackgroundErrorMessage(response))
  }

  return {
    stopReason: resolveBackgroundStopReason(response),
    text: resolveOpenAIFinalAnswerText(response?.output, String(response?.output_text || '')),
    reasoning: extractReasoningText(response),
    usage: withWebSearchCalls(normalizeOpenAIBackgroundUsage(response?.usage || null), response?.output),
    toolCalls: [],
    sources: [],
    providerToolOutputs: [],
    providerToolStatuses: [],
    providerResponseMeta: buildResponseMeta(response),
  }
}

export async function awaitOpenAIBackgroundResponse({
  client = null,
  response = null,
  abortSignal = null,
} = {}) {
  if (!client) {
    throw new Error('OpenAI background client is required.')
  }
  let activeResponse = response
  try {
    if (typeof client.awaitResponse === 'function') {
      return await client.awaitResponse(normalizeId(activeResponse?.id), {
        response: activeResponse,
        abortSignal,
      })
    }
    if (!isTerminalResponseStatus(activeResponse?.status)) {
      activeResponse = await pollOpenAIBackgroundResponseUntilTerminal(client, activeResponse?.id, abortSignal)
    }
  } catch (error) {
    if (String(error?.name || '').toLowerCase() === 'aborterror' || String(error?.code || '').toUpperCase() === 'ABORT_ERR') {
      await cancelOpenAIBackgroundResponse(client, activeResponse?.id)
    }
    throw error
  }

  return buildOpenAIBackgroundResponsePayload(activeResponse)
}

export async function createOpenAIBackgroundResponse({
  maxOutputTokens = null,
  apiKey = '',
  modelId = '',
  messages = [],
  runtimeSettings = null,
  openaiOptions = {},
  abortSignal = null,
  requestContext = {},
  onProviderWarning = null,
} = {}) {
  const { client, response, providerResponseMeta } = await startOpenAIBackgroundResponse({
    maxOutputTokens,
    apiKey,
    modelId,
    messages,
    runtimeSettings,
    openaiOptions,
    requestContext,
    onProviderWarning,
  })
  const payload = await awaitOpenAIBackgroundResponse({
    client,
    response,
    abortSignal,
  })
  return { ...payload, providerResponseMeta: { ...providerResponseMeta, ...payload.providerResponseMeta } }
}

export function __setOpenAIBackgroundClientFactoryForTests(factory = null) {
  openAIBackgroundClientFactory = typeof factory === 'function' ? factory : null
}

export function __resetOpenAIBackgroundClientFactoryForTests() {
  openAIBackgroundClientFactory = null
}

export function __setOpenAIBackgroundTimingForTests({
  pollIntervalMs = 1000,
  maxWaitMs = 10 * 60 * 1000,
} = {}) {
  openAIBackgroundPollIntervalMs = Math.max(0, Number(pollIntervalMs || 0) || 0)
  openAIBackgroundMaxWaitMs = Math.max(1, Number(maxWaitMs || 0) || 1)
}

export function __resetOpenAIBackgroundTimingForTests() {
  openAIBackgroundPollIntervalMs = 1000
  openAIBackgroundMaxWaitMs = 10 * 60 * 1000
}

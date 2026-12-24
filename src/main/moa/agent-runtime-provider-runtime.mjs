import {
  getProviderRetryAfterSeconds,
  isProviderQuotaExceededError,
} from '../api-clients/provider-policy.mjs'
import { localAgentConnectionError } from '../../common/api-clients/local-agent-provider.mjs'

// Once a run is stopped, an agent's in-flight stream writes are refused ("cannot mutate finalized
// run"); that error is a consequence of the stop, so a stopped agent reports this instead.
export const STOPPED_AGENT_MESSAGE = 'Stopped before it finished.'

const MIN_AGENT_STREAM_TIMEOUT_MS = 5_000

// "429" counts only as a standalone number: ids such as run_b20d1548-d981-429f-… contain it too.
const STANDALONE_429 = /(^|[^\w-])429(?![\w-])/

export function createAgentToolFailure(message) {
  return Object.assign(new Error(message), { code: 'agent_tool_failure' })
}

function isRateLimitError(errorLike) {
  const msg = String(errorLike?.message || '').trim().toLowerCase()
  const status = Number(errorLike?.status ?? errorLike?.statusCode ?? 0)
  return (
    status === 429
    || STANDALONE_429.test(msg)
    || msg.includes('rate limit')
    || msg.includes('too many requests')
  )
}

export function classifyAgentProviderFailure(errorLike = null, {providerId = ''} = {}) {
  if (errorLike?.code === 'agent_tool_failure') {
    return { status: 'failed', retryAfterSeconds: 0, error: String(errorLike.message || 'Tool execution failed.') }
  }
  const errorText = [errorLike?.message, errorLike?.responseBody, errorLike?.cause?.message, errorLike?.cause?.responseBody]
    .filter(Boolean).join('\n')
  if (/credit balance (?:is )?too low|insufficient (?:credits|credit balance)|not enough credits/i.test(errorText)) {
    return { status: 'provider_unavailable', retryAfterSeconds: 0,
      error: `Provider credits are exhausted. Add credits or choose another configured provider.\n\n${errorText}` }
  }
  const quotaExceeded = isProviderQuotaExceededError(errorLike)
  const rateLimited = quotaExceeded || isRateLimitError(errorLike)
  const retryAfterSeconds = rateLimited ? getProviderRetryAfterSeconds(errorLike) : 0
  if (!rateLimited) {
    return {
      status: 'failed',
      retryAfterSeconds: 0,
      error: localAgentConnectionError(providerId,errorLike?.message) || String(errorLike?.message || 'Unknown agent error.'),
    }
  }
  const retryHint = retryAfterSeconds > 0 ? ` Retry after about ${retryAfterSeconds}s.` : ''
  const original = String(errorLike?.message || '').trim()
  if (!quotaExceeded) {
    return {
      status: 'rate_limited',
      retryAfterSeconds,
      error: original
        ? `Provider rate limited the request.${retryHint}\n\n${original}`
        : `Provider rate limited the request.${retryHint}`.trim(),
    }
  }
  return {
    status: 'rate_limited',
    retryAfterSeconds,
    error: original
      ? `Provider quota exceeded.${retryHint}\n\n${original}`
      : `Provider quota exceeded.${retryHint}`.trim(),
  }
}

export function isAgentRateLimitError(errorLike) {
  return isRateLimitError(errorLike)
}

export function resolveAgentProviderRuntimeSettings(providerId = '', providerRuntimeSettings = {}, reasoningEffort = undefined) {
  const normalizedProviderId = String(providerId || '').trim()
  if (!normalizedProviderId || !providerRuntimeSettings || typeof providerRuntimeSettings !== 'object') {
    return reasoningEffort ? { reasoningEffort } : undefined
  }
  const shared = providerRuntimeSettings[normalizedProviderId]
  const settings = reasoningEffort !== undefined ? { ...(shared || {}) } : shared
  if (reasoningEffort !== undefined) {
    if (reasoningEffort) settings.reasoningEffort = reasoningEffort
    else delete settings.reasoningEffort
  }
  if (!settings || typeof settings !== 'object') return settings
  if (normalizedProviderId !== 'openai') return settings
  return {
    ...settings,
    transportMode: 'responses_stream',
    // Managed agents return text and reviewable workspace edits, not attachment previews.
    // Keep image generation on the root chat, which owns its staging and history contracts.
    ...(Array.isArray(settings.enabledHostedTools) ? {
      enabledHostedTools: settings.enabledHostedTools.filter(tool => String(tool).trim().toLowerCase() !== 'image_generation'),
    } : {}),
  }
}

export function buildAgentRequestContext({ runtime, projectFolder, roundAgentTools }) {
  return {
    projectId: runtime.projectId,
    // Each helper/subagent owns its own durable context id and turn id, isolating
    // its prompt cache key and chainless Turn State ledger from siblings and root chat.
    threadId: runtime.contextOwnerId || runtime.threadId,
    turnId: runtime.contextOwnerTurnId || runtime.turnId || '',
    projectFolder, workspacePath: projectFolder,
    toolNames: Object.keys(roundAgentTools || {}),
  }
}

export function resolveAgentStreamIdleTimeoutMs(providerId = '', runtime = {}) {
  const policy = runtime?.policy && typeof runtime.policy === 'object'
    ? runtime.policy
    : null
  const configuredTimeoutMs = (
    String(providerId || '').trim().toLowerCase() === 'ollama'
    || String(providerId || '').trim().toLowerCase() === 'lmstudio'
  )
    ? Number(policy?.localAgentStreamIdleTimeoutMs || 0)
    : Number(policy?.agentStreamIdleTimeoutMs || 0)
  const fallbackTimeoutMs = configuredTimeoutMs > 0 ? configuredTimeoutMs : 0
  if (fallbackTimeoutMs <= 0) return 0
  return Math.max(MIN_AGENT_STREAM_TIMEOUT_MS, Math.round(fallbackTimeoutMs))
}

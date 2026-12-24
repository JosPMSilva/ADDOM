import * as vault from '../vault.mjs'
import { getSettings } from '../settings.mjs'
import { getOpenAIPlanAuthService } from '../openai-plan/openai-plan-auth-service.mjs'
import { normalizeOpenAIProviderAuthMethod } from '../../common/api-clients/provider-credential-state.mjs'

// The credential an OpenAI request runs with: an API key (`api_key`) or the ChatGPT plan token
// (`chatgpt_plan`), which goes where an API key would and is recognised by the Responses client.

function normalizeId(value = '') {
  return String(value || '').trim()
}

const MISSING_PREREQUISITE_MESSAGE = 'OpenAI authentication is not ready yet. Update OpenAI in Settings and try again.'

function resolveOpenAIExecutionCanonicalErrorClass(blockedReason = '') {
  const reason = normalizeId(blockedReason).toLowerCase()
  return reason === 'missing_api_key' || reason === 'chatgpt_plan_sign_in_required' ? 'missing_prerequisite' : ''
}

function readyAuth(authMethod, apiKey) {
  return {
    ok: true,
    authMethod,
    apiKey,
    blockedReason: '',
    blockedMessage: '',
    canonicalErrorClass: '',
    userFacingBlockedReason: '',
    userFacingBlockedMessage: '',
  }
}

function blockedAuth(authMethod, blockedReason, blockedMessage, userFacingBlockedMessage = MISSING_PREREQUISITE_MESSAGE) {
  return {
    ok: false,
    authMethod,
    apiKey: '',
    blockedReason,
    blockedMessage,
    canonicalErrorClass: 'missing_prerequisite',
    userFacingBlockedReason: 'missing_prerequisite',
    userFacingBlockedMessage,
  }
}

export function resolveSelectedOpenAIAuthMethod(settings = null) {
  const source = settings && typeof settings === 'object' ? settings : {}
  return normalizeOpenAIProviderAuthMethod(source?.providerAuthSettings?.openai?.authMethod, 'api_key')
}

export function resolveOpenAIExecutionAuth({
  apiKey = '',
  getSettingsFn = getSettings,
  getKey = vault.getKey,
  peekOpenAIPlanToken = () => getOpenAIPlanAuthService().peekAccessToken(),
  isOpenAIPlanToken = (token) => getOpenAIPlanAuthService().ownsAccessToken(token),
} = {}) {
  const explicitApiKey = normalizeId(apiKey)
  if (explicitApiKey) {
    const plan = typeof isOpenAIPlanToken === 'function' && isOpenAIPlanToken(explicitApiKey)
    return readyAuth(plan ? 'chatgpt_plan' : 'api_key', explicitApiKey)
  }

  const settings = typeof getSettingsFn === 'function' ? getSettingsFn() : {}
  // The plan token goes where an API key would; the Responses client recognises it and sends the
  // request through the plan fetch, which renews the token before use. Never a stored API key.
  if (resolveSelectedOpenAIAuthMethod(settings) === 'chatgpt_plan') {
    const planToken = normalizeId(typeof peekOpenAIPlanToken === 'function' ? peekOpenAIPlanToken() : '')
    if (planToken) return readyAuth('chatgpt_plan', planToken)
    const message = 'Sign in with ChatGPT in Settings, Providers, to use your ChatGPT plan.'
    return blockedAuth('chatgpt_plan', 'chatgpt_plan_sign_in_required', message, message)
  }

  const storedApiKey = normalizeId(typeof getKey === 'function' ? getKey('openai') : '')
  if (storedApiKey) return readyAuth('api_key', storedApiKey)
  return blockedAuth('api_key', 'missing_api_key', 'No API key for openai. Add it in Settings.')
}

// Agents use the route chosen in Settings. On the ChatGPT plan they never fall back to a stored
// API key; on the API-key route they use the stored key.
export function resolvePreferredOpenAIAgentAuth(options = {}) {
  const { model, ...authOptions } = options && typeof options === 'object' ? options : {}
  void model
  return resolveOpenAIExecutionAuth(authOptions)
}

export function createOpenAIExecutionAuthError(auth = null) {
  const source = auth && typeof auth === 'object' ? auth : {}
  const error = new Error(
    normalizeId(source.userFacingBlockedMessage)
    || normalizeId(source.blockedMessage)
    || 'OpenAI authentication is unavailable for this runtime path.',
  )
  error.code = 'openai_auth_blocked'
  error.providerId = 'openai'
  error.authMethod = normalizeId(source.authMethod) || 'api_key'
  error.reason = normalizeId(source.blockedReason) || 'openai_auth_blocked'
  error.canonicalErrorClass = resolveOpenAIExecutionCanonicalErrorClass(source.canonicalErrorClass || source.blockedReason)
  error.userFacingReason = normalizeId(source.userFacingBlockedReason || source.canonicalErrorClass)
  error.userFacingMessage = normalizeId(source.userFacingBlockedMessage || source.blockedMessage)
  error.diagnosticMessage = normalizeId(source.blockedMessage)
  return error
}

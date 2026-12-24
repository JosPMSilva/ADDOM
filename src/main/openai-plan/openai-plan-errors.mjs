// Errors on the ChatGPT plan route. The plan answers with its own codes. Most stop the turn with a message that says what to do;
// the ones that say "try again later" are passing (a 503 for the user or the usage check) and reconnect like any server fault.
// Some 400s carry `{detail: …}` instead of `{error: {…}}`.
const PLAN_ERROR_MESSAGES = Object.freeze({
  subscription_sharing_usage_limit_exceeded: 'You have reached your ChatGPT plan usage limit. Check ChatGPT Settings, Usage, for when it resets.',
  subscription_sharing_workplace_individual_usage_limit_exceeded: 'You have reached the usage limit your ChatGPT workspace admin set for you. Ask them to raise it.',
  subscription_sharing_usage_unavailable: 'ChatGPT usage cannot be checked right now. Try again later.',
  subscription_sharing_user_not_eligible: 'This ChatGPT account cannot use its plan in other apps. Use an OpenAI API key or another provider.',
  subscription_sharing_unsupported_capability: 'This request uses a feature the ChatGPT plan route does not support.',
  subscription_sharing_route_not_supported: 'The ChatGPT plan route does not support this request.',
  subscription_sharing_invalid_user: 'This ChatGPT sign-in is no longer valid. Sign in again in Settings, Providers.',
  subscription_sharing_user_unavailable: 'Your ChatGPT account is unavailable for now. Try again later.',
  chatpass_v2_scope_not_authorized: 'This ChatGPT sign-in is not allowed to make this request. Sign in again in Settings, Providers.',
  chatpass_v2_invalid_authorization_context: 'This ChatGPT sign-in is not allowed to make this request. Sign in again in Settings, Providers.',
})
const PLAN_ERROR_CODES = Object.keys(PLAN_ERROR_MESSAGES)
const PASSING_PLAN_ERROR_CODES = new Set(['subscription_sharing_user_unavailable', 'subscription_sharing_usage_unavailable'])

function parseBody(text = '') {
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

// The typed error for a failed plan response, or null when the SDK's own handling fits
// (rate limits without a plan code, server errors, context overflow).
export function createOpenAIPlanResponseError({ status = 0, bodyText = '', modelId = '', retryAfter = '' } = {}) {
  const body = parseBody(bodyText)
  const providerMessage = String(body?.error?.message || body?.detail || '').trim()
  const providerCode = String(body?.error?.code || '').trim()
  const planCode = PLAN_ERROR_CODES.find((code) => providerCode === code || String(bodyText).includes(code)) || ''
  let message = ''
  let code = planCode
  if (planCode) {
    message = PLAN_ERROR_MESSAGES[planCode]
    if (planCode === 'subscription_sharing_unsupported_capability' && providerMessage) message = `${message} ${providerMessage}`
  } else if (providerCode === 'model_not_found') {
    code = 'model_not_found'
    message = `${modelId || 'This model'} is not available on your ChatGPT plan. Choose another model, or use an OpenAI API key.`
  } else if (status === 401) {
    code = 'chatgpt_plan_unauthorized'
    message = 'ChatGPT did not accept this sign-in. Sign in again in Settings, Providers.'
  } else if (!body?.error && typeof body?.detail === 'string' && body.detail.trim()) {
    code = 'invalid_request'
    message = `The ChatGPT plan route rejected the request: ${body.detail.trim()}`
  } else {
    return null
  }
  const error = new Error(message)
  error.name = 'OpenAIPlanError'
  error.code = 'chatgpt_plan_error'
  error.planErrorCode = code
  error.providerId = 'openai'
  error.authMethod = 'chatgpt_plan'
  error.statusCode = status
  error.isRetryable = PASSING_PLAN_ERROR_CODES.has(code)
  if (retryAfter) error.responseHeaders = { 'retry-after': String(retryAfter) }
  error.userFacingMessage = message
  error.providerMessage = providerMessage
  // The plan-limit state reads this shape (openai-plan-limit-error.mjs).
  if (code === 'subscription_sharing_usage_limit_exceeded' || code === 'subscription_sharing_workplace_individual_usage_limit_exceeded') {
    error.reason = 'usage_limit_exceeded'
    error.data = { error: { code: 'usage_limit_exceeded', message: providerMessage || message } }
  }
  return error
}

export function resolveOpenAIPlanError(error) {
  for (let current = error, depth = 0; current && depth < 5; current = current.cause || current.lastError, depth += 1) {
    if (current.code === 'chatgpt_plan_error') return current
  }
  return null
}

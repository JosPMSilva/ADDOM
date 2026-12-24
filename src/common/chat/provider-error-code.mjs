import { OPENROUTER_BLOCKING_REASON_CODES } from '../api-clients/openrouter-chat-eligibility.mjs'

// Provider failure kinds that change the recovery guidance shown above the technical details.
// command_failed: a /pipeline, /review or /council run failed; its own message is the guidance.
const PROVIDER_ERROR_CODES = new Set([
  'connection_closed', 'billing', 'account_plan_limit', 'openrouter_route_ineligible', 'command_failed',
  'model_unavailable', 'key_rejected', 'rate_limited', 'provider_down', 'model_silent', 'local_server_off', 'network_unreachable',
  'addom_storage_failed',
])

export function normalizeProviderErrorCode(value = '') {
  const code = String(value || '').trim().toLowerCase()
  return PROVIDER_ERROR_CODES.has(code) ? code : ''
}

// The specific reason behind a provider error code, when that code has known reasons.
export function normalizeProviderErrorReasonCode(providerErrorCode = '', value = '') {
  const reason = String(value || '').trim().toLowerCase()
  return normalizeProviderErrorCode(providerErrorCode) === 'openrouter_route_ineligible'
    && OPENROUTER_BLOCKING_REASON_CODES.includes(reason) ? reason : ''
}

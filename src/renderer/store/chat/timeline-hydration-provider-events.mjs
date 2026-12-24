import { buildOpenAIBackgroundCompletedActivity } from '../../components/chat/chat-event-bridge-openai.mjs'


export function hydrateProviderTimelineActivity({
  kind = '',
  activity = {},
  meta = {},
  content = '',
} = {}) {
  const nextActivity = activity && typeof activity === 'object' ? { ...activity } : {}
  if (kind === 'openai_continuity_status') {
    nextActivity.type = 'info'
    const responseId = String(meta.responseId || '').trim()
    const serviceTier = String(meta.serviceTier || '').trim()
    const reconnectAttempt = Number(meta.websocketReconnectAttempt || 0) || 0
    const reconnectMaxAttempts = Number(meta.websocketReconnectMaxAttempts || 0) || 0
    const reconnectReason = String(meta.websocketReconnectReason || '').trim()
    const websocketRecovered = meta.websocketRecovered === true
    const websocketFallbackAfterReconnectExhausted = meta.websocketFallbackAfterReconnectExhausted === true
    const websocketBypassReason = String(meta.websocketBypassReason || '').trim()
    const websocketStoredResponseRecoveryAttempted = meta.websocketStoredResponseRecoveryAttempted === true
    const websocketRecoveredFromStoredResponse = meta.websocketRecoveredFromStoredResponse === true
    const transportMode = String(meta.transportMode || '').trim()
    const configuredTransportMode = String(meta.configuredTransportMode || '').trim()
    const transportSelectionReason = String(meta.transportSelectionReason || '').trim()
    const websocketReuseMode = String(meta.websocketReuseMode || '').trim()
    nextActivity.label = responseId
      ? 'OpenAI response state tracked'
      : 'OpenAI response state unavailable'
    nextActivity.detail = [
      responseId ? `response_id: ${responseId}` : '',
      meta.conversationId ? `conversation_id: ${String(meta.conversationId)}` : '',
      meta.model ? `model: ${String(meta.model)}` : '',
      meta.status ? `status: ${String(meta.status)}` : '',
      meta.continuityMode ? `continuity_mode: ${String(meta.continuityMode)}` : '',
      transportMode ? `transport_mode: ${transportMode}` : '',
      configuredTransportMode ? `configured_transport_mode: ${configuredTransportMode}` : '',
      transportSelectionReason ? `transport_selection_reason: ${transportSelectionReason}` : '',
      websocketReuseMode ? `websocket_reuse_mode: ${websocketReuseMode}` : '',
      typeof meta.websocketPooledConnection === 'boolean'
        ? `websocket_pooled_connection: ${meta.websocketPooledConnection ? 'true' : 'false'}`
        : '',
      typeof meta.websocketReusedConnection === 'boolean'
        ? `websocket_reused_connection: ${meta.websocketReusedConnection ? 'true' : 'false'}`
        : '',
      reconnectAttempt > 0 ? `websocket_reconnect_attempt: ${reconnectAttempt}` : '',
      reconnectMaxAttempts > 0 ? `websocket_reconnect_max_attempts: ${reconnectMaxAttempts}` : '',
      reconnectReason ? `websocket_reconnect_reason: ${reconnectReason}` : '',
      websocketRecovered ? 'websocket_recovered: true' : '',
      websocketFallbackAfterReconnectExhausted ? 'websocket_fallback_after_reconnect_exhausted: true' : '',
      websocketBypassReason ? `websocket_bypass_reason: ${websocketBypassReason}` : '',
      websocketStoredResponseRecoveryAttempted ? 'websocket_stored_response_recovery_attempted: true' : '',
      websocketRecoveredFromStoredResponse ? 'websocket_recovered_from_stored_response: true' : '',
      typeof meta.promptCachingEnabled === 'boolean'
        ? `prompt_caching_enabled: ${meta.promptCachingEnabled ? 'true' : 'false'}`
        : '',
      meta.background === true ? 'background: true' : '',
      serviceTier ? `service_tier: ${serviceTier}` : '',
      Number(meta.cachedTokens || 0) > 0 ? `cached_tokens: ${Number(meta.cachedTokens)}` : '',
    ].filter(Boolean).join('\n')
    return nextActivity
  }

  if (kind === 'openai_websocket_reconnect') {
    const status = String(meta.status || content || '').trim().toLowerCase()
    const attempt = Number(meta.attempt || 0) || 0
    const maxAttempts = Number(meta.maxAttempts || 0) || 0
    const reason = String(meta.reason || '').trim()
    const waitMs = Number(meta.waitMs || 0) || 0
    nextActivity.type = (
      status === 'fallback'
      || status === 'exhausted'
      || status === 'stored_response_recovery_failed'
    )
      ? 'warning'
      : 'info'
    if (status === 'reconnecting') {
      nextActivity.label = `Reconnecting... ${attempt}/${maxAttempts || attempt || 1}`
    } else if (status === 'recovering_stored_response') {
      nextActivity.label = 'Recovering the final response from stored state'
    } else if (status === 'recovered_stored_response') {
      nextActivity.label = 'Recovered the final response from stored state'
    } else if (status === 'stored_response_recovery_failed') {
      nextActivity.label = 'Stored-response recovery failed'
    } else if (status === 'recovered') {
      nextActivity.label = `Reconnected after retry ${attempt}/${maxAttempts || attempt || 1}`
    } else if (status === 'fallback') {
      nextActivity.label = 'Falling back to the standard OpenAI stream'
    } else if (status === 'exhausted') {
      nextActivity.label = `Reconnect exhausted (${attempt}/${maxAttempts || attempt || 1})`
    } else if (status === 'cancelled') {
      nextActivity.label = `Reconnect cancelled (${attempt}/${maxAttempts || attempt || 1})`
    } else {
      nextActivity.label = 'OpenAI WebSocket transport update'
    }
    nextActivity.detail = [
      status ? `status: ${status}` : '',
      reason ? `reason: ${reason}` : '',
      meta.responseId ? `response_id: ${String(meta.responseId)}` : '',
      waitMs > 0 ? `wait_ms: ${waitMs}` : '',
    ].filter(Boolean).join('\n')
    return nextActivity
  }

  if (kind === 'background_response_queued') {
    nextActivity.type = 'info'
    nextActivity.label = 'OpenAI background response queued'
    nextActivity.detail = [
      meta.jobId ? `job_id: ${String(meta.jobId)}` : '',
      meta.responseId ? `response_id: ${String(meta.responseId)}` : '',
      meta.model ? `model: ${String(meta.model)}` : '',
    ].filter(Boolean).join('\n')
    return nextActivity
  }

  if (kind === 'background_response_completed') {
    return { ...nextActivity, ...buildOpenAIBackgroundCompletedActivity({ ...nextActivity, ...meta }) }
  }

  if (kind === 'background_response_failed') {
    nextActivity.type = 'result'
    nextActivity.isError = true
    nextActivity.label = 'OpenAI background response failed'
    nextActivity.detail = [
      meta.jobId ? `job_id: ${String(meta.jobId)}` : '',
      meta.responseId ? `response_id: ${String(meta.responseId)}` : '',
      content ? `message: ${String(content)}` : '',
    ].filter(Boolean).join('\n')
    return nextActivity
  }

  return null
}
export function isLocalStreamedOpenAICommentaryHydration(eventMeta = {}) {
  const providerId = String(eventMeta?.providerId || '').trim().toLowerCase()
  if (providerId !== 'openai') return false
  return String(eventMeta?.transportMode || '').trim().toLowerCase() === 'responses_stream'
}

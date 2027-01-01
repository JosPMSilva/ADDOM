import { sanitizeTextForSecrets, redactKnownSecrets } from '../../common/security/secret-sanitization.mjs'
import {
  buildFailureTechnicalDetails,
  buildRunbookErrorReason,
  extractProviderErrorDetail,
  formatProviderErrorForUser,
  isProviderConnectionClosedError,
  withAttachmentSupportHint,
  withModelSelectionHint,
} from './chat-error-hints.mjs'
import { trimText } from './tool-event-mapper.mjs'
import { compactionFailureCode, resolveProviderFailureCode } from './provider-failure-code.mjs'
import { isProviderBillingError } from '../api-clients/provider-policy.mjs'
import { resolveProviderContextLimitError } from './provider-context-limit-error.mjs'
import { resolveOpenAIPlanLimitError } from '../openai-plan/openai-plan-limit-error.mjs'

export function emitStreamFailure({
  outerErr = null,
  providerId = '',
  model = '',
  apiKey = '',
  errorDiagnostics = {},
  send = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  commitFailureTurn = null,
} = {}) {
  const secrets = [apiKey]
  const redact = (value) => sanitizeTextForSecrets(value, secrets)
  const isStaleNoProgress = (
    outerErr?.streamStale === true
    || String(outerErr?.code || '').trim().toLowerCase() === 'provider_stream_stale'
  )
  const normalizedProviderError = redact(formatProviderErrorForUser(
    outerErr,
    providerId,
    model,
    { secrets },
  ))
  const hinted = withAttachmentSupportHint(
    withModelSelectionHint(normalizedProviderError, providerId, model),
    providerId,
    model,
  )
  const providerDetail = extractProviderErrorDetail(outerErr, { secrets })
  const runbookReason = trimText(
    buildRunbookErrorReason({
      err: outerErr,
      providerId,
      model,
      summarizedMessage: hinted,
      providerDetail,
      detailMode: errorDiagnostics.runbookDetailMode,
      diagnostics: errorDiagnostics,
      secrets,
    }),
    4200,
  )
  const cardMessage = trimText(
    String(hinted || normalizedProviderError || 'No output generated. Check turn runbook for errors.'),
    320,
  ) || 'No output generated. Check turn runbook for errors.'
  if (isStaleNoProgress) {
    sendTurnState('stale', {
      status: 'stale',
      label: 'stale/no progress',
      reason: runbookReason || String(normalizedProviderError || 'provider_stream_stale'),
    })
  }
  const terminalReason = runbookReason || String(normalizedProviderError || 'unknown_error')
  const contextLimitError = resolveProviderContextLimitError(outerErr)
  const partialAssistantText = String(outerErr?.partialAssistantText || '')
  const summaryFailure = outerErr?.contextCompaction?.providerFailure
  const accountPlanLimit = resolveOpenAIPlanLimitError(outerErr)
    || (summaryFailure?.accountPlanLimit ? { resetHint: summaryFailure.resetHint || '' } : null)
  const localPromptBudgetBlock = outerErr?.localPromptBudgetBlocked === true && outerErr?.promptBudget
    ? {
      kind: 'local_prompt_budget_block',
      inputTokens: Number(outerErr.promptBudget.safeEstimateTokens || 0) || 0,
      limitTokens: Number(outerErr.promptBudget.hardLimitTokens || 0) || 0,
    }
    : null
  const ownCode = ['openrouter_route_ineligible', 'command_failed'].includes(outerErr?.code)
  const failureCode = ownCode ? '' : compactionFailureCode(summaryFailure) || resolveProviderFailureCode(outerErr, { providerId })
  const technicalDetails = trimText(buildFailureTechnicalDetails(outerErr, { providerId, model, providerDetail, secrets }), 2000)
  const errorMeta = redactKnownSecrets({
    ...(outerErr?.code === 'openrouter_route_ineligible'
      ? { providerErrorCode: outerErr.code, reasonCode: outerErr.reasonCode }
      : outerErr?.code === 'command_failed' ? { providerErrorCode: 'command_failed' } : {}),
    ...(outerErr?.nativeToolHistory ? { nativeToolHistory: outerErr.nativeToolHistory } : {}),
    ...(outerErr?.contextCompaction ? { contextCompaction: outerErr.contextCompaction } : {}),
    ...(localPromptBudgetBlock ? { localPromptBudgetBlock } : {}),
    ...(accountPlanLimit ? { providerErrorCode: 'account_plan_limit', accountPlanLimitResetHint: accountPlanLimit.resetHint }
      : isProviderBillingError(outerErr) ? { providerErrorCode: 'billing' }
      : isProviderConnectionClosedError(outerErr) ? { providerErrorCode: 'connection_closed' }
      : failureCode ? { providerErrorCode: failureCode } : {}),
    ...(contextLimitError ? { contextLimitError, providerId: String(providerId || ''), model: String(model || '') } : {}),
    ...(partialAssistantText.trim() ? { partialAssistantText } : {}),
    ...(technicalDetails ? { technicalDetails } : {}),
  }, secrets)
  if (typeof commitFailureTurn === 'function') {
    commitFailureTurn({
      secrets,
      message: cardMessage,
      reason: terminalReason,
      errorMeta,
      errorPayload: errorMeta,
    })
    return
  }
  persistTimelineEvent('chat_error', {
    role: 'system',
    content: `Error: ${cardMessage}`,
    meta: errorMeta,
  })
  send('chat:error', { message: cardMessage, ...errorMeta })
  sendTurnState('completed', {
    status: 'error',
    reason: terminalReason,
  })
}

// What a settled turn's status row says besides its status: why it failed, or what to know about it.
// One list for every failure and warning, so they read alike wherever a turn is drawn.
import { REPLY_REFUSED } from '../../../common/chat/refused-reply.mjs'
import { normalizeDeclinedActions } from '../../../common/chat/declined-actions.mjs'
import { compactionFailureText, compactionRateLimitRetryText } from './compaction-notice-model.mjs'

// Failures whose cause is known, by provider error code or by the turn's own failure reason.
const KNOWN_FAILURES = Object.freeze({
  model_unavailable: 'This model isn’t available. Choose another model, then send again.',
  key_rejected: 'The provider did not accept your API key or sign-in. Check it in Settings › Providers, then retry.',
  rate_limited: 'The provider’s request limit was reached. Wait before retrying, or choose another model.',
  provider_down: 'The provider is having problems right now. Retry in a moment, or choose another model.',
  model_silent: 'The model stopped responding. Retry, or choose another model.',
  local_server_off: 'The local model server isn’t running. Start Ollama or LM Studio, then retry.',
  network_unreachable: 'ADDOM could not reach the provider. Check your internet connection, then retry.',
  addom_storage_failed: 'ADDOM could not save this turn, so it stopped. The model and your key are not the cause. Check the details, then retry.',
  missing_api_key: 'No API key is saved for this provider. Add one in Settings › Providers, then retry.',
  chatgpt_plan_sign_in_required: 'You are not signed in to ChatGPT. Sign in under Settings › Providers, then retry.',
  project_folder_missing: 'This project’s folder is missing. Locate the folder or remove the project.',
  stream_setup_failed: 'ADDOM could not start this turn. Retry.',
  model_capability_probe_failed: 'ADDOM could not check whether this model can use tools, so nothing was sent. Retry, or choose another model.',
  model_delegation_unsupported: 'This model cannot work with agents. Choose another model, then send again.',
  no_output: 'The model ended without an answer. Retry, or choose another model.',
  textual_tool_call: 'The model wrote its action as plain text, so ADDOM did not run it. Retry, or choose another model.',
  attachment_unreadable: 'ADDOM could not read an attached file. Attach it again or send without it.',
})
// Reasons that call for the same words as a cause above.
const SAME_WORDS = Object.freeze({ availability_unsupported: 'model_unavailable', computer_use_preview_disabled: 'model_unavailable' })

// Nothing was wrong with the request: once the account, provider or connection is back, the chat can go on
// from the steps it finished instead of running the whole request again.
const OUTSIDE_FAILURES = new Set(['account_plan_limit', 'billing', 'rate_limited', 'connection_closed',
  'network_unreachable', 'model_silent', 'provider_down', 'local_server_off'])

function knownFailureText(code, t) {
  const key = SAME_WORDS[code] || code
  return Object.hasOwn(KNOWN_FAILURES, key)
    ? t(`core:contextSafety.turnFailure.${key}`, { defaultValue: KNOWN_FAILURES[key] })
    : ''
}

function providerFailureText(message, t) {
  switch (message.providerErrorCode) {
    case 'command_failed':
      return String(message.content ?? '').replace(/^Error:\s*/, '')
    case 'connection_closed':
      return t('core:contextSafety.connectionClosed')
    case 'billing':
      return t('core:contextSafety.providerBilling', { defaultValue: 'The provider account has no credit left for this request. Add credit with the provider, or choose another provider or model, then send again.' })
    case 'account_plan_limit':
      return [
        t('core:contextSafety.accountPlanLimit'),
        message.accountPlanLimitResetHint ? t('core:contextSafety.accountPlanLimitReset', { reset: message.accountPlanLimitResetHint }) : '',
      ].filter(Boolean).join(' ')
    case 'openrouter_route_ineligible':
      return message.providerErrorReasonCode === 'openrouter_classifier_route'
        ? t('core:contextSafety.openrouterClassifierRoute', { defaultValue: 'This OpenRouter model is a safety classifier, not a chat model. Choose another model, then send again.' })
        : t('core:contextSafety.openrouterNoTextOutput', { defaultValue: 'This OpenRouter model does not return plain text replies, so it cannot run chat turns. Choose another model, then send again.' })
    default:
      return knownFailureText(message.providerErrorCode, t) || knownFailureText(message.failureReason, t)
        || t('core:contextSafety.providerFailure', { defaultValue: 'The model could not finish this turn. Check the details, then retry.' })
  }
}

function failureText(message, { t, locale }) {
  if (message.localPromptBudgetBlock?.kind === 'local_prompt_budget_block') {
    const format = new Intl.NumberFormat(locale)
    return [
      t('core:contextSafety.localBudgetStopped', { defaultValue: 'ADDOM stopped this request before sending it.' }),
      t('core:contextSafety.localBudgetCounts', {
        input: format.format(message.localPromptBudgetBlock.inputTokens),
        limit: format.format(message.localPromptBudgetBlock.limitTokens),
        defaultValue: 'Input budget {{input}} of {{limit}} tokens.',
      }),
    ].join(' ')
  }
  if (message.compactionRateLimit?.kind === 'compaction_rate_limit') {
    return [t('core:contextSafety.compactionRateLimit.stopped'), compactionRateLimitRetryText(message.compactionRateLimit, { t, locale })]
      .filter(Boolean).join(' ')
  }
  // A summary call the provider refused for a known reason: that reason and its next step say more
  // than that compaction failed.
  if (message.compactionFailureReason === 'summary_provider_failed' && message.providerErrorCode) return providerFailureText(message, t)
  if (message.compactionFailureReason) return compactionFailureText(message.compactionFailureReason, t)
  switch (message.failureReason) {
    case 'agent_failed':
      return t('core:agentConversation.failed', { defaultValue: 'This agent could not finish its task. Check the details.' })
    case 'max_tool_rounds':
      return t('core:contextSafety.toolRoundLimit', {
        count: message.maxToolRounds || Number(String(message.content ?? '').match(/Maximum tool call rounds \((\d+)\)/)?.[1]) || 200,
        defaultValue: 'This turn reached the limit of {{count}} tool rounds. Completed actions and file changes were kept. Choose Continue to resume from the saved context.',
      })
    case REPLY_REFUSED:
      return [
        t('core:contextSafety.replyRefused', { defaultValue: 'The provider declined this reply, so its text was removed. Rephrase your message, or choose another model.' }),
        message.leftOutOfHistory ? t('core:contextSafety.replyRefusedLeftOut', { defaultValue: 'Later requests leave this message out.' }) : '',
      ].filter(Boolean).join(' ')
    case 'unsupported_execution_claim':
      return t('core:contextSafety.unverifiedExecution', { defaultValue: 'The model reported actions without matching tool results. Check the details, then retry.' })
    case 'consecutive_tool_errors':
      return t('core:contextSafety.repeatedToolFailure', { defaultValue: 'The same action kept failing, so this turn stopped. Check the failed action details, then retry.' })
    case 'repeated_tool_call_loop':
      return t('core:contextSafety.repeatedToolLoop', { defaultValue: 'The model repeated the same action without making progress, so this turn stopped. Completed actions were kept. Rephrase the request or choose another model, then send again.' })
    default:
  }
  if (message.contextLimitError) {
    return t(message.contextLimitError.limitTokens > 0 ? 'core:contextSafety.overflowKnown' : 'core:contextSafety.overflowUnknown', {
      limit: message.contextLimitError.limitTokens,
    })
  }
  return providerFailureText(message, t)
}

// ADDOM's own record of the turn, so a reply claiming that something ran is contradicted.
function noActionNotice(declinedActions, t) {
  const counts = normalizeDeclinedActions(declinedActions)
  if (!counts) return null
  // Invalid arguments get their own line only when nothing else stopped the turn; mixed with a
  // block or a decline they count as stopped by ADDOM.
  const stopped = counts.blocked + (counts.invalid || 0)
  const reason = stopped === 0 ? 'declined'
    : counts.declined > 0 ? 'mixed'
      : counts.blocked === 0 ? 'invalid' : 'blocked'
  const reasonDefaults = {
    declined: 'You did not approve.',
    blocked: 'ADDOM blocked the requested actions.',
    invalid: 'The requested actions had invalid arguments.',
    mixed: 'You did not approve some actions; ADDOM blocked the rest.',
  }
  const reasonText = t(`core:chat.noActionNotice.${reason}`, { defaultValue: reasonDefaults[reason] })
  return {
    id: 'turn-no-action-notice',
    // The user's own decision is no news to them.
    tone: reason === 'declined' ? 'quiet' : 'warning',
    text: `${t('core:chat.noActionNotice.title', { defaultValue: 'No action ran in this turn.' })} ${reasonText}`,
  }
}

export function turnNotices(message = null, { t, locale = 'en' } = {}) {
  if (!message || message.role !== 'assistant' || message.status === 'streaming') return []
  if (message.status !== 'error') return [noActionNotice(message.declinedActions, t)].filter(Boolean)
  return [{
    id: 'turn-failure-notice',
    tone: 'danger',
    text: failureText(message, { t, locale }),
    details: message.providerErrorCode === 'command_failed' ? '' : String(message.technicalDetails || message.content || ''),
    canContinue: OUTSIDE_FAILURES.has(message.providerErrorCode),
    canSwitchAccount: message.providerErrorCode === 'account_plan_limit',
    canCompact: Boolean(message.contextLimitError) || message.localPromptBudgetBlock?.kind === 'local_prompt_budget_block',
  }]
}

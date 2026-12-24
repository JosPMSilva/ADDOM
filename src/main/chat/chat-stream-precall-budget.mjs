import {
  buildProviderTruncationEffectivePromptBudget,
  buildSafeProviderTruncationOccupancyEstimate,
  resolvePromptBudgetGateEstimateTokens,
} from '../../common/chat/provider-truncation-budget-policy.mjs'
import { assertCompactionSucceeded } from './continuity/compaction-failure.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { isApplicationNoticeMessage } from '../../common/chat/turn-user-message.mjs'

function normalizePositiveInt(value, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return Math.max(0, Math.round(Number(fallback || 0) || 0))
  return Math.max(0, Math.round(n))
}

function rowRole(row) {
  return String(row?.role || '').trim().toLowerCase()
}

function rowHasPart(row, type) {
  return Array.isArray(row?.content) && row.content.some((part) => part?.type === type)
}

function isToolResultRow(row) {
  return rowRole(row) === 'tool' || rowHasPart(row, 'tool-result')
}

// A user request or same-turn steering: not a tool result, and not a notice ADDOM added.
function isUserRequestRow(row) {
  return rowRole(row) === 'user' && !isToolResultRow(row) && !isApplicationNoticeMessage(row)
}

// The oldest removable unit: one message, or an assistant message with tool calls together with
// the tool results that answer it. Removing only one half leaves a result without its call (or
// a call without its result), and providers reject the whole request.
function findOldestRemovableSpan(rows, protectedIndexes) {
  for (let index = 0; index < rows.length; index += 1) {
    if (protectedIndexes.has(index) || (rowRole(rows[index]) === 'system' && !isHistoryExecutionContext(rows[index]))) continue
    let length = 1
    if (isToolResultRow(rows[index]) || rowHasPart(rows[index], 'tool-call')) {
      while (index + length < rows.length && isToolResultRow(rows[index + length])) length += 1
    }
    while (isHistoryExecutionContext(rows[index + length])
      && rows[index + length].addomHistory.turnId === rows[index].addomHistory?.turnId) length += 1
    if ([...protectedIndexes].some(protectedIndex => protectedIndex > index && protectedIndex < index + length)) continue
    return { index, length }
  }
  return null
}

export function trimHistoryToPromptBudget(history = [], {
  activeTurnId = '',
  effectivePromptBudgetTokens = 0,
  estimateHistoryTokens = () => 0,
} = {}) {
  const budgetTokens = Math.max(0, Math.round(Number(effectivePromptBudgetTokens || 0) || 0))
  const rows = Array.isArray(history) ? [...history] : []
  if (budgetTokens <= 0 || rows.length <= 1) {
    return { history: rows, removedCount: 0 }
  }
  let removedCount = 0
  while (
    rows.length > 1
    && buildSafeProviderTruncationOccupancyEstimate(estimateHistoryTokens(rows)) > budgetTokens
  ) {
    // The request the model is working on stays: without it the remaining tool traffic has no task.
    let latestUserIndex = -1
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (isUserRequestRow(rows[index])) {
        latestUserIndex = index
        break
      }
    }
    const requestTurnId = activeTurnId || rows[latestUserIndex]?.addomHistory?.turnId
    const protectedIndexes = new Set(rows.flatMap((row, index) => isUserRequestRow(row)
      && (index === latestUserIndex || (requestTurnId && row.addomHistory?.turnId === requestTurnId)) ? [index] : []))
    const span = findOldestRemovableSpan(rows, protectedIndexes)
    if (!span) break
    rows.splice(span.index, span.length)
    removedCount += span.length
  }
  return { history: rows, removedCount }
}

export function resolvePromptBudgetHardLimitTokens({
  promptBudgetProfile = null,
  effectivePromptBudget = null,
} = {}) {
  const profile = promptBudgetProfile && typeof promptBudgetProfile === 'object'
    ? promptBudgetProfile
    : null
  const limits = [
    normalizePositiveInt(profile?.localPreflightInputCeilingTokens, 0),
    normalizePositiveInt(effectivePromptBudget?.effectivePromptBudgetTokens, 0),
  ].filter((tokens) => tokens > 0)
  return limits.length > 0 ? Math.min(...limits) : 0
}

// The one budget the engine plans against and the send gate checks: the engine's input ceiling is
// the gate's hard limit, and on key routes the gate compares the same raw estimate with it
// (resolvePromptBudgetGateEstimateTokens).
export function resolveDispatchContextBudget({ modelContext = {}, promptBudgetProfile = null, effectivePromptBudget = null } = {}) {
  const budget = effectivePromptBudget || buildProviderTruncationEffectivePromptBudget({
    modelContextLimitTokens: modelContext?.limitTokens, maxOutputTokens: modelContext?.maxOutputTokens })
  const hardLimitTokens = resolvePromptBudgetHardLimitTokens({ promptBudgetProfile, effectivePromptBudget: budget })
  return { modelWindowTokens: modelContext?.limitTokens, outputReserveTokens: budget.outputReserveTokens, inputCeilingTokens: hardLimitTokens,
    sendGateLimitTokens: hardLimitTokens }
}

export function createPromptBudgetHardLimitError({
  providerId = '',
  model = '',
  safeEstimateTokens = 0,
  hardLimitTokens = 0,
  promptEstimateTokens = 0,
  promptBudgetProfileId = '',
  dominantContributors = [],
} = {}) {
  const provider = String(providerId || '').trim().toLowerCase() || 'selected provider'
  const modelId = String(model || '').trim()
  const target = modelId ? `${provider}/${modelId}` : provider
  const safeEstimate = normalizePositiveInt(safeEstimateTokens, 0)
  const hardLimit = normalizePositiveInt(hardLimitTokens, 0)
  const rawEstimate = normalizePositiveInt(promptEstimateTokens, 0)
  const message = [
    `This request exceeds the current input budget for ${target} (${safeEstimate} estimated tokens; limit ${hardLimit}).`,
    'Compact this conversation or send less context, then retry.',
  ].join(' ')
  const err = new Error(message)
  err.name = 'PromptBudgetHardLimitError'
  err.code = 'prompt_budget_hard_limit_exceeded'
  err.localPromptBudgetBlocked = true
  err.providerId = provider
  err.model = modelId
  err.promptBudget = {
    safeEstimateTokens: safeEstimate,
    promptEstimateTokens: rawEstimate,
    hardLimitTokens: hardLimit,
    promptBudgetProfileId: String(promptBudgetProfileId || '').trim(),
    dominantContributors: Array.isArray(dominantContributors) ? dominantContributors : [],
  }
  return err
}

export function shouldBlockForPromptBudgetHardLimit({
  safeEstimateTokens = 0,
  hardLimitTokens = 0,
} = {}) {
  const safeEstimate = normalizePositiveInt(safeEstimateTokens, 0)
  const hardLimit = normalizePositiveInt(hardLimitTokens, 0)
  return hardLimit > 0 && safeEstimate > hardLimit
}

export async function enforceEffectivePromptBudget({
  authMethod = 'api_key',
  configuredTriggerTokens = 0,
  activeToolDefinitions = {},
  history = [],
  effectivePromptBudget = null,
  estimateHistoryTokens = () => 0,
  compactHistoryForContextWindow = async () => ({ compacted: false, history }),
  applyCompactionIfNeeded = () => {},
  modelContext = {},
  providerId = '',
  model = '',
  apiKey = '',
  loop = null,
  send = () => {},
  persistTimelineEvent = () => {},
  threadId = '',
  turnId = '',
} = {}) {
  const promptBudget = effectivePromptBudget && typeof effectivePromptBudget === 'object'
    ? effectivePromptBudget
    : {}
  const effectivePromptBudgetTokens = Math.max(
    0,
    Math.round(Number(promptBudget.effectivePromptBudgetTokens || 0) || 0),
  )
  let promptOccupancyEstimateTokens = Math.max(0, Number(estimateHistoryTokens(history) || 0) || 0)
  const gateEstimate = tokens => resolvePromptBudgetGateEstimateTokens(tokens)
  let safePromptOccupancyEstimateTokens = gateEstimate(promptOccupancyEstimateTokens)
  if (effectivePromptBudgetTokens <= 0 || safePromptOccupancyEstimateTokens <= effectivePromptBudgetTokens) {
    return {
      promptOccupancyEstimateTokens,
      safePromptOccupancyEstimateTokens,
      enforced: false,
      aggressiveCompactionApplied: false,
    }
  }

  const minimumHistory = trimHistoryToPromptBudget(history, {
    activeTurnId: turnId, effectivePromptBudgetTokens: 1, estimateHistoryTokens,
  }).history
  const protectedMinimumFits = gateEstimate(estimateHistoryTokens(minimumHistory)) <= effectivePromptBudgetTokens
  const aggressiveCompaction = !protectedMinimumFits ? null : await compactHistoryForContextWindow(history, {
    // The assembler counts schemas in the complete envelope. Reserving them
    // again here would make an otherwise valid required context falsely fail.
    modelLimit: effectivePromptBudgetTokens,
    configuredTriggerTokens,
    authMethod,
    activeToolDefinitions,
    activeTurnId: turnId,
    providerId,
    model: model ?? '',
    apiKey,
    abortSignal: loop?.abortController?.signal || null,
    threadId,
  })
  assertCompactionSucceeded(aggressiveCompaction)
  const applyAggressive = compaction => { if (compaction) applyCompactionIfNeeded({
    compaction,
    preparedHistory: Array.isArray(compaction?.history) ? compaction.history : null,
    history,
    modelContext,
    send,
    persistTimelineEvent,
    threadId,
    turnId,
  }) }
  applyAggressive(aggressiveCompaction)
  promptOccupancyEstimateTokens = Math.max(0, Number(estimateHistoryTokens(history) || 0) || 0)
  safePromptOccupancyEstimateTokens = gateEstimate(promptOccupancyEstimateTokens)
  // Gate -> compact -> re-check. The engine counts its own envelope and the gate counts the
  // dispatched request; when they disagree and the compacted request is still over the gate,
  // compact once more against a ceiling shrunk by the measured overshoot. A second miss falls
  // through to the gate's typed block below.
  let recheckCompaction = null
  if (aggressiveCompaction?.compacted === true && safePromptOccupancyEstimateTokens > effectivePromptBudgetTokens) {
    const base = resolveDispatchContextBudget({ modelContext, effectivePromptBudget: promptBudget, authMethod })
    const shrink = effectivePromptBudgetTokens / safePromptOccupancyEstimateTokens
    recheckCompaction = await compactHistoryForContextWindow(history, {
      modelLimit: effectivePromptBudgetTokens, configuredTriggerTokens, authMethod, activeToolDefinitions,
      activeTurnId: turnId, providerId, model: model ?? '', apiKey, abortSignal: loop?.abortController?.signal || null, threadId,
      contextBudget: { ...base, inputCeilingTokens: Math.max(1, Math.floor(base.inputCeilingTokens * shrink * 0.95)) },
    })
    assertCompactionSucceeded(recheckCompaction)
    applyAggressive(recheckCompaction)
    promptOccupancyEstimateTokens = Math.max(0, Number(estimateHistoryTokens(history) || 0) || 0)
    safePromptOccupancyEstimateTokens = gateEstimate(promptOccupancyEstimateTokens)
  }
  const lastCompaction = recheckCompaction?.compacted === true ? recheckCompaction : aggressiveCompaction

  // A request still over the gate goes on to the final full-envelope gate, which records its typed block.
  return {
    promptOccupancyEstimateTokens,
    safePromptOccupancyEstimateTokens,
    enforced: true,
    aggressiveCompactionApplied: aggressiveCompaction?.compacted === true,
    compaction: lastCompaction?.compacted === true ? lastCompaction : null,
  }
}

// The /compact command: compact now, and with commandOnly stop after it.
export function normalizeManualCompactionTurnOptions(turnOptions = {}) {
  const openai = turnOptions?.openai && typeof turnOptions.openai === 'object'
    ? turnOptions.openai
    : {}
  return {
    requested: openai.forceManualCompaction === true,
    commandOnly: openai.forceManualCompaction === true && openai.commandOnly === true,
  }
}

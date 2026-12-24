import { estimateSingleTurnCost } from './chat-cost-estimator.mjs'
import { resolveThreadCountAnchor } from './context-count-anchor-store.mjs'
import { resolveProviderModelTransform } from '../api-clients/provider-model-transform.mjs'
import { OLLAMA_TOOL_FORMAT_PROMPT } from './prompt-constants.mjs'
import { upsertExecutionBriefPrompt } from './execution-brief-prompt.mjs'
import { estimateTextTokens } from './token-utils.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } from '../../common/chat/provider-truncation-budget-policy.mjs'
import { resolveDispatchContextBudget } from './chat-stream-precall-budget.mjs'
import { selectCheckpointDispatch } from './continuity/checkpoint-dispatch.mjs'
import { resolvePreCallPromptBudgetProfile } from './chat-stream-precall-budget-profile.mjs'
import { markHostInstructions } from './host-context-rows.mjs'
import { prepareOpenAITurnMessages, isTurnContextOpener } from '../api-clients/openai-turn-instructions.mjs'
import { isWakeTurnOpenerMessage } from '../../common/chat/turn-user-message.mjs'
import { restoreTurnOpeners, turnOpenerSnapshotMessage } from './turn-opener-history.mjs'
import { applyProjectContext, PROJECT_CONTEXT_UPDATE_KIND, projectContextUpdateRow, withoutStaleProjectContextNotices } from './project-context.mjs'
import { headCheckpointId } from './continuity/checkpoint-store.mjs'
import { getDb } from '../memory/db.mjs'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { resolveProjectContextRoom } from './project-context-room.mjs'
import { preparePdfParts, usesLocalPdf } from './pdf-input.mjs'

// The history as the first round will dispatch it. A thread with a context
// checkpoint is restored from it, as the round does; otherwise the round's
// conditioning projects old tool results to the prompt budget before sending,
// so the estimate counts the projected copy. Routes whose provider holds the
// history are neither restored nor projected, as in the round. compactionDue:
// the restore needs a compaction first, so the round re-estimates after it.
async function dispatchShapedHistory(history, { providerId, model, authMethod, providerRuntimeSettings, promptBudgetProfile,
  modelContext, threadId, activeTurnId, tools, continuityRuntime, apiKey, abortSignal, errorDiagnostics }) {
  const effectivePromptBudget = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({
      modelContextLimitTokens: modelContext?.limitTokens, maxOutputTokens: modelContext?.maxOutputTokens }), { providerId, model, authMethod })
  const contextBudget = resolveDispatchContextBudget({ modelContext, promptBudgetProfile, effectivePromptBudget, authMethod })
  if (errorDiagnostics) errorDiagnostics.dispatchContextBudget = contextBudget
  const selectionOptions = { threadId, activeTurnId, tools, providerId, model, authMethod, providerRuntimeSettings, contextBudget }
  let selected
  try { selected = selectCheckpointDispatch(history, selectionOptions) }
  catch (error) {
    if (!error.contextCompaction || !continuityRuntime?.recoverCheckpoint) throw error
    await continuityRuntime.recoverCheckpoint(history, error, { ...selectionOptions, apiKey, abortSignal,
      activeToolDefinitions: tools, summaryInputCeilingTokens: promptBudgetProfile?.localPreflightInputCeilingTokens })
    selected = selectCheckpointDispatch(history, selectionOptions)
  }
  return selected
}

// The stored system prompt keeps one blank line between blocks and no outer whitespace, so its bytes
// (and the provider's cached prefix) stay the same from turn to turn.
const collapseBlankRuns = content => String(content ?? '').replace(/\n{3,}/g, '\n\n').trim()

export async function bootstrapTurnHistory({
  history = [],
  mode = 'execute',
  modeSystemPrompt = '',
  runtimeContextBlock = '',
  modeRulesPrompt = '',
  providerId = '',
  model = '',
  modelContext = { limitTokens: 0, maxOutputTokens: null, source: 'estimated' },
  userMessage = '',
  projectFolder = '',
  activeThreadId = '',
  activeTurnId = '',
  turnOpenerEventId = 0,
  ollamaToolPromptEnabled = false,
  delegationAvailable = false,
  executionBriefPrompt = '',
  executionBriefParts = null,
  emitPromptComposition = false,
  authMethod = '',
  serviceTier = '',
  promptBudgetProfile = null,
  apiKey = '', turnOptions = {}, resolveLearnedBudgetProfile, continuityRuntime = null, abortSignal = null,
  providerRuntimeSettings = null,
  activeToolDefinitions = {},
  supportsVision = false,
  errorDiagnostics = null,
  send = () => {},
  sendNotice = () => {},
  persistTimelineEvent = () => {},
  userDataPath = getUserDataPath(),
} = {}) {
  promptBudgetProfile = await resolvePreCallPromptBudgetProfile({ providerId, model, apiKey, promptBudgetProfile,
    providerRuntimeSettings, turnOptions, resolveLearnedBudgetProfile })
  let historyWithMemory = Array.isArray(history) ? [...history] : []
  // Each turn's context stays on its own opener as sent, so the next turn's prefix is the same bytes
  // on every prefix-cached route.
  const briefForHistory = executionBriefParts?.stable || executionBriefPrompt

  const existingSysIdx = historyWithMemory[0]?.role === 'system' && !isHistoryExecutionContext(historyWithMemory[0]) ? 0 : -1
  if (existingSysIdx >= 0) {
    const existingContent = String(historyWithMemory[existingSysIdx].content ?? '')
    if (!existingContent.startsWith('You are ADDOM')) {
      const ollamaExtra = ollamaToolPromptEnabled ? '\n\n' + OLLAMA_TOOL_FORMAT_PROMPT : ''
      historyWithMemory[existingSysIdx] = {
        ...historyWithMemory[existingSysIdx],
        content: collapseBlankRuns(upsertExecutionBriefPrompt(modeSystemPrompt + ollamaExtra + '\n\n' + existingContent, briefForHistory)),
      }
    } else {
      let nextContent = String(modeSystemPrompt || '').trim() || existingContent
      // Every mode's rules stay in the prompt; the Turn State names the mode in force.
      if (modeRulesPrompt && !nextContent.includes('[ADDOM Modes]')) {
        nextContent = nextContent + '\n\n' + modeRulesPrompt
      }
      if (!nextContent.includes('[ADDOM Runtime Context]')) {
        nextContent = nextContent + '\n\n' + runtimeContextBlock
      }
      if (ollamaToolPromptEnabled && !nextContent.includes('[OLLAMA TOOL-CALL FORMAT]')) {
        nextContent = nextContent + '\n\n' + OLLAMA_TOOL_FORMAT_PROMPT
      }
      nextContent = collapseBlankRuns(upsertExecutionBriefPrompt(nextContent, briefForHistory))
      if (nextContent !== existingContent) {
        historyWithMemory[existingSysIdx] = {
          ...historyWithMemory[existingSysIdx],
          content: nextContent,
        }
      }
    }
  } else {
    const newSysContent = ollamaToolPromptEnabled
      ? modeSystemPrompt + '\n\n' + OLLAMA_TOOL_FORMAT_PROMPT
      : modeSystemPrompt
    historyWithMemory = [{
      role: 'system',
      content: upsertExecutionBriefPrompt(newSysContent, briefForHistory),
    }, ...historyWithMemory]
  }


  const sysIdx = historyWithMemory.findIndex((m) => m.role === 'system')
  if (sysIdx >= 0) historyWithMemory[sysIdx] = markHostInstructions(historyWithMemory[sysIdx])
  // The user's instruction files: the thread's baseline for this context epoch, and a recorded
  // notice when a file changed since it was last sent. Any turn reads them, wake turns included.
  // Sizes are measured against the room this thread has before it compacts, not the model's input limit.
  const projectContextRoom = resolveProjectContextRoom({ providerId, model, authMethod, modelContext, providerRuntimeSettings })
  const placeProjectContext = async (rows) => {
    const epochId = activeThreadId ? headCheckpointId(getDb(), activeThreadId) || '' : ''
    const placed = await applyProjectContext(rows, { threadId: activeThreadId, turnId: activeTurnId, projectFolder,
      userDataPath, epochId, roomTokens: projectContextRoom, estimateTokens: estimateTextTokens })
    for (const notice of placed.notices) sendNotice(notice)
    return { ...placed, epochId }
  }
  const projectContext = await placeProjectContext(historyWithMemory)
  historyWithMemory = projectContext.history
  if (projectContext.update) {
    const recorded = activeThreadId && activeTurnId ? persistTimelineEvent(PROJECT_CONTEXT_UPDATE_KIND, {
      role: 'user', content: projectContext.update.content,
      meta: { threadId: activeThreadId, turnId: activeTurnId, projectContext: projectContext.update.projectContext },
    }) : null
    historyWithMemory.push(projectContextUpdateRow({ ...projectContext.update, sourceEventId: recorded?.event?.eventId }))
  }
  {
    if (activeThreadId) historyWithMemory = restoreTurnOpeners(activeThreadId, historyWithMemory)
    const opener = historyWithMemory.findLastIndex((row, index) => isTurnContextOpener(row, historyWithMemory[index - 1]))
    // The turn's opening row carries its turn and the event that recorded it, so after a compaction
    // that covers the event the row is known as covered (it goes before the summary, held) even when
    // no other row of its turn is left after the cut, and its held form can point to that event.
    const openerEventId = Number(turnOpenerEventId) > 0 ? Number(turnOpenerEventId) : 0
    if (opener >= 0 && (userMessage || openerEventId || isWakeTurnOpenerMessage(historyWithMemory[opener]))) {
      const meta = historyWithMemory[opener].addomHistory || {}
      historyWithMemory[opener] = { ...historyWithMemory[opener], addomHistory: { ...meta, turnId: activeTurnId,
        ...(openerEventId && !(Number(meta.sourceEventId) > 0) ? { sourceEventId: openerEventId } : {}) } }
    }
    if (sysIdx >= 0 && executionBriefParts) historyWithMemory[sysIdx] = { ...historyWithMemory[sysIdx], addomTurnContext: executionBriefParts.fields }
    const alreadyCaptured = historyWithMemory[opener]?.addomHistory?.turnContextCaptured
    const request = historyWithMemory[opener]
    const pdfOptions = {
      threadId: activeThreadId, providerId, model, authMethod, modelContext, providerRuntimeSettings,
      tools: activeToolDefinitions, supportsVision, history: historyWithMemory, promptBudgetProfile, signal: abortSignal,
    }
    if (!alreadyCaptured && Array.isArray(request?.content)) {
      const parts = await preparePdfParts(request.content, pdfOptions)
      if (parts !== request.content) {
        historyWithMemory[opener] = { ...request,
          content: parts.map(part => part.pdfText ? { type: 'text', text: part.pdfText } : part),
          addomHistory: { ...request.addomHistory, requestContent: userMessage },
        }
      }
    }
    // Switching from a native-PDF route to a local-PDF route mid-thread leaves earlier turns with
    // deferred PDF file parts. Convert them deterministically (preferring read_source pointers) so
    // the new route keeps attachment:<id> access instead of stripping them as unsupported files.
    const preferReference = Object.hasOwn(activeToolDefinitions, 'read_source')
    for (let index = 0; index < historyWithMemory.length; index += 1) {
      if (index === opener && !alreadyCaptured) continue
      const row = historyWithMemory[index]
      if (row?.role !== 'user' || !Array.isArray(row.content)) continue
      if (!row.content.some(part => part?.type === 'file' && usesLocalPdf(part, providerId, model))) continue
      try {
        const parts = await preparePdfParts(row.content, { ...pdfOptions, preferReference })
        if (parts !== row.content) {
          historyWithMemory[index] = {
            ...row,
            content: parts.map(part => part.pdfText ? { type: 'text', text: part.pdfText } : part),
          }
        }
      } catch (error) {
        if (abortSignal?.aborted || error?.name === 'AbortError') throw error
        const reason = String(error?.message || 'PDF could not be prepared on this model.').trim()
        historyWithMemory[index] = {
          ...row,
          content: row.content.map(part => {
            if (part?.type !== 'file' || !usesLocalPdf(part, providerId, model)) return part
            const name = JSON.stringify(part.filename || part.fileName || 'document.pdf')
            const ref = part.attachmentId ? `, attachment:${part.attachmentId}` : ''
            return { type: 'text', text: `[PDF ${name}${ref}: ${reason}]` }
          }),
        }
      }
    }
    historyWithMemory = prepareOpenAITurnMessages(historyWithMemory)
    if (opener >= 0 && !alreadyCaptured && activeThreadId && activeTurnId) persistTimelineEvent('turn_context_snapshot', {
      role: 'system', content: '', meta: { turnOpener: { providerId, model, message: turnOpenerSnapshotMessage(historyWithMemory[opener]) } },
    })
  }
  const systemPromptContent = sysIdx >= 0 ? String(historyWithMemory[sysIdx]?.content ?? '') : ''
  const promptCompositionPayload = {
    threadId: activeThreadId,
    turnId: activeTurnId,
    mode,
    delegationAvailable: !!delegationAvailable,
    systemPromptTokens: estimateTextTokens(systemPromptContent),
    runtimeContextTokens: estimateTextTokens(runtimeContextBlock),
    executionBriefTokens: estimateTextTokens(executionBriefPrompt),
    emittedAt: Date.now(),
  }
  if (emitPromptComposition) {
    commitProjectedTimelineEvent({
      persistTimelineEvent, send, kind: 'prompt_composition',
      options: {
        role: 'system',
        content: `Prompt composition: system=${promptCompositionPayload.systemPromptTokens} tokens, execution_brief=${promptCompositionPayload.executionBriefTokens}.`,
        meta: promptCompositionPayload,
      },
      channel: 'chat:prompt-composition', payload: promptCompositionPayload,
    })
  }

  {
    const requestConfig = resolveProviderModelTransform({ providerId, modelId: model })
      .resolveInvocationConfig({ runtimeSettings: providerRuntimeSettings, requestContext: { mode } })
    const shaped = await dispatchShapedHistory(historyWithMemory, { providerId, model, authMethod, providerRuntimeSettings,
      promptBudgetProfile, modelContext, threadId: activeThreadId, activeTurnId, tools: activeToolDefinitions,
      apiKey, continuityRuntime, abortSignal, errorDiagnostics })
    historyWithMemory = shaped.history
    // A compaction while shaping committed the files as they were then; the restored tail can carry
    // notices sent before it, which the new baseline already holds.
    if (activeThreadId && (headCheckpointId(getDb(), activeThreadId) || '') !== projectContext.epochId) {
      historyWithMemory = (await placeProjectContext(historyWithMemory)).history
    } else {
      historyWithMemory = withoutStaleProjectContextNotices(historyWithMemory, projectContext.baselineKey)
    }
    if (errorDiagnostics) errorDiagnostics.contextSelection = shaped.selection
    const preTurnCostEstimate = estimateSingleTurnCost({
      providerId,
      authMethod,
      serviceTier,
      model: model ?? '',
      mode,
      history: shaped.history,
      activeToolDefinitions,
      // The same count as the round's precall estimate.
      countAnchor: resolveThreadCountAnchor({ threadId: activeThreadId, providerId, model, authMethod: authMethod || 'api_key' }),
      providerRuntimeSettings, threadId: activeThreadId,
      modelContext: requestConfig?.maxOutputTokens > 0
        ? { ...modelContext, maxOutputTokens: requestConfig.maxOutputTokens } : modelContext,
    })
    const costEstimatePayload = {
      ...preTurnCostEstimate,
      contextSelection: shaped.selection,
      threadId: activeThreadId,
      turnId: activeTurnId,
      authMethod: String(authMethod || '').trim().toLowerCase(),
      ...(serviceTier ? { serviceTier: String(serviceTier) } : {}),
      // The counts are of the history before that compaction; the round sends
      // a new estimate once it has compacted.
      ...(shaped.compactionDue ? { compactionDue: true } : {}),
      emittedAt: Date.now(),
    }
    commitProjectedTimelineEvent({
      persistTimelineEvent, send, kind: 'chat_cost_estimate',
      options: {
        role: 'system',
        content: costEstimatePayload.estimatedUsd != null && Number.isFinite(Number(costEstimatePayload.estimatedUsd))
          ? `Pre-turn estimate: ${costEstimatePayload.estimatedTotalTokens} tokens (~$${Number(costEstimatePayload.estimatedUsd).toFixed(4)}).`
          : `Pre-turn estimate: ${costEstimatePayload.estimatedTotalTokens} tokens.`,
        meta: costEstimatePayload,
      },
      channel: 'chat:cost-estimate', payload: costEstimatePayload,
    })
  }

  return historyWithMemory
}

import { randomUUID } from 'node:crypto'
import { getCachedModelCapabilities } from '../api-clients/ai-provider-capability-probes.mjs'
import { canonicalizeRequestedModel } from '../../common/api-clients/ai-provider-model-utils.mjs'
import { resolveModelContextLimit } from '../../common/api-clients/model-context-limits.mjs'
import { resolveOpenAIExecutionAuth } from '../api-clients/openai-execution-auth.mjs'
import { registerAgentContextOwner } from '../chat/continuity/context-owner-store.mjs'
import { createWorkerContextSources } from '../chat/continuity/worker-context-sources.mjs'
import { compactWorkerContext } from '../chat/continuity/worker-context-compaction.mjs'
import { resolveCompactionRoute } from '../chat/continuity/compaction-route.mjs'
import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } from '../../common/chat/provider-truncation-budget-policy.mjs'
import { openAIInputCapTokens } from '../../common/api-clients/openai-input-cap.mjs'
import { mapProviderContextUsage } from '../chat/context-usage-provider-mapping.mjs'
import { buildWorkerContextUsageSnapshot } from './agent-conversation-telemetry.mjs'

const routeKey = ({ providerId = '', model = '', authMethod = '' } = {}) => {
  const provider = String(providerId || '').trim().toLowerCase()
  const effectiveModel = canonicalizeRequestedModel(provider, model).effectiveModelId || String(model || '').trim()
  return [provider, effectiveModel, String(authMethod || 'api_key').trim().toLowerCase()].join('\n')
}

export function resolveWorkerCompactionApiKey({
  targetProviderId = '',
  selectedAuthMethod = '',
  runtime = {},
  resolveOpenAIAuth = resolveOpenAIExecutionAuth,
} = {}) {
  const provider = String(targetProviderId || '').trim().toLowerCase()
  const authMethod = String(selectedAuthMethod || '').trim().toLowerCase()
  if (provider === 'openai') {
    if (authMethod === 'chatgpt_plan') {
      const resolved = resolveOpenAIAuth({
        apiKey: '',
        getSettingsFn: () => ({ providerAuthSettings: { openai: { authMethod: 'chatgpt_plan' } } }),
      })
      return resolved?.ready ? String(resolved.apiKey || '') : ''
    }
    if (authMethod === 'api_key') {
      const candidate = typeof runtime.getApiKey === 'function' ? String(runtime.getApiKey(targetProviderId) || '').trim() : ''
      const resolved = candidate
        ? resolveOpenAIAuth({ apiKey: candidate })
        : resolveOpenAIAuth({ apiKey: '', getSettingsFn: () => ({ providerAuthSettings: { openai: { authMethod: 'api_key' } } }) })
      if (resolved?.authMethod === 'chatgpt_plan') {
        const apiKeyAuth = resolveOpenAIAuth({
          apiKey: '',
          getSettingsFn: () => ({ providerAuthSettings: { openai: { authMethod: 'api_key' } } }),
        })
        return apiKeyAuth?.ready ? String(apiKeyAuth.apiKey || '') : ''
      }
      return resolved?.ready ? String(resolved.apiKey || '') : ''
    }
  }
  return typeof runtime.getApiKey === 'function' ? String(runtime.getApiKey(targetProviderId) || '') : ''
}

// A worker's budget: the window less this request's output reserve. Routes that may cut an
// over-long prompt without an error (Ollama) keep the gate margin here too, as the root chat does.
export function workerContextBudget({ providerId = '', model = '', authMethod = 'api_key', windowTokens = 0, outputReserveTokens = 0 } = {}) {
  const window = Number(windowTokens) || 0, reserve = Number(outputReserveTokens) || 0
  const inputCeilingTokens = applyProviderInputLimits({ effectivePromptBudgetTokens: Math.max(0, window - reserve) }, { providerId, model, authMethod })
    .effectivePromptBudgetTokens
  return { modelWindowTokens: window, outputReserveTokens: reserve, inputCeilingTokens }
}

// The root chat's rule: the room kept for the reply is the output limit (a named one, else the model's)
// up to a fifth of the window. Only a named limit is sent, so the reply itself is not capped.
export function workerOutputReserve({ windowTokens = 0, outputTokens = 0, maxOutputTokens = 0 } = {}) {
  const named = Number(maxOutputTokens) > 0 ? Math.min(Number(maxOutputTokens), outputTokens) : 0
  const reserve = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens,
    maxOutputTokens: named || outputTokens }).outputReserveTokens
  return { named, reserve }
}

// The conversation binding is host-owned, not supplied by the agent. Workers
// share the checkpoint engine but never borrow the root chat's context head.
export function createManagedContextRuntime({ db, rootThreadId, projectId = '', workingSetProjectRoot = '', conversationId, turnId, providerId = '', model = '', runtime = {}, onNotice = () => {}, onContextUsage = () => {} }) {
  const owner = registerAgentContextOwner({ conversationId, rootThreadId, db })
  const contextSources = createWorkerContextSources({ ownerId: owner.id, turnId, db, providerId, model })
  // The last request the provider measured, per route, since the worker's last
  // compaction: the count anchors to it as the root chat's does to its usage rows.
  const lastMeasured = new Map()
  const routeWindowMeta = new Map()
  let pendingDispatch = null
  const emitContextUsage = (snapshot, { persist = false } = {}) => {
    if (!snapshot) return
    if (persist) {
      try { contextSources.captureContextUsage(snapshot) } catch { /* telemetry persistence is non-fatal */ }
    }
    try { onContextUsage(snapshot) } catch { /* telemetry observer is non-fatal */ }
  }
  return {
    contextOwnerId: owner.id, contextOwnerTurnId: turnId, contextDatabase: db, contextSources,
    captureToolEvidence: contextSources.captureToolResult,
    recordDispatchEnvelope(snapshot) {
      pendingDispatch = snapshot?.scope === 'full_request' ? snapshot : null
      if (!pendingDispatch || !(Number(pendingDispatch.inputTokens) > 0)) return
      const key = routeKey(pendingDispatch)
      if (lastMeasured.has(key)) return
      const meta = routeWindowMeta.get(key) || {}
      emitContextUsage(buildWorkerContextUsageSnapshot({
        providerId: pendingDispatch.providerId,
        modelId: pendingDispatch.model,
        authMethod: pendingDispatch.authMethod || 'api_key',
        modelLimit: meta.modelLimit || 0,
        maxOutputTokens: meta.maxOutputTokens || 0,
        source: meta.source || '',
        limitProvenance: meta.limitProvenance || '',
        limitPrecision: meta.limitPrecision || '',
        occupancyTokens: pendingDispatch.inputTokens,
        occupancySource: 'estimated_history',
        occupancyConfidence: 'calibrated_estimate',
        occupancyProvenance: 'calibrated_estimate',
        contextBreakdown: meta.contextBreakdown || null,
      }))
    },
    recordProviderUsage(usage) {
      const dispatch = pendingDispatch
      pendingDispatch = null
      if (!dispatch || usage?.inputTokensReported === false) return
      const mapped = mapProviderContextUsage({ providerId: dispatch.providerId, usage, requestScope: 'full_request' })
      const providerTokens = Number(mapped.providerOccupancyTokens)
      if (mapped.occupancySource !== 'provider_last_request' || !Number.isSafeInteger(providerTokens) || providerTokens <= 0) return
      if (!(Number(dispatch.inputTokens) > 0)) return
      const key = routeKey(dispatch)
      lastMeasured.set(key, { eventId: 0, turnId, round: Number(dispatch.round) || 0, requestId: dispatch.requestId,
        providerId: dispatch.providerId, model: dispatch.model, authMethod: dispatch.authMethod || 'api_key', providerTokens,
        estimateTokens: dispatch.inputTokens, checkpointId: String(dispatch.checkpointSelection?.checkpointId || ''),
        outputTokens: Number(usage?.outputTokens) || 0, reasoningTokens: Number(usage?.reasoningTokens) || 0,
        replyEventIds: null })
      const meta = routeWindowMeta.get(key) || {}
      emitContextUsage(buildWorkerContextUsageSnapshot({
        providerId: dispatch.providerId,
        modelId: dispatch.model,
        authMethod: dispatch.authMethod || 'api_key',
        modelLimit: meta.modelLimit || 0,
        maxOutputTokens: meta.maxOutputTokens || 0,
        source: meta.source || '',
        limitProvenance: meta.limitProvenance || '',
        limitPrecision: meta.limitPrecision || '',
        occupancyTokens: providerTokens,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'exact',
        occupancyProvenance: 'provider_reported',
        providerVerifiedTokens: providerTokens,
        contextBreakdown: meta.contextBreakdown || null,
      }), { persist: true })
    },
    recordReplyEventIds({ providerId = '', model = '', authMethod = 'api_key', eventIds = null } = {}) {
      const entry = lastMeasured.get(routeKey({ providerId, model, authMethod }))
      const ids = Array.isArray(eventIds) ? eventIds.filter(id => Number.isSafeInteger(id) && id > 0) : []
      if (entry && ids.length) entry.replyEventIds = ids
    },
    async compactContext(context) {
      const { providerId, model, history, tools, maxOutputTokens, authMethod = 'api_key', requestContext = null } = context
      const cached = getCachedModelCapabilities(providerId, model, { authMethod })
      const known = runtime.contextModelLimits
      const resolved = resolveModelContextLimit(providerId, model, { liveModel: cached ? { ...cached, id: model } : null, authMethod })
      // contextModelLimits is an internal adapter capability snapshot. Its input
      // is the whole window; subtract this request's output reserve exactly once.
      const fullWindow = Number(known?.inputTokens || cached?.contextWindowTokens || resolved.limitTokens)
      const output = Number(known?.outputTokens || cached?.maxOutputTokens || resolved.maxOutputTokens || Math.floor(fullWindow / 4))
      const { named, reserve } = workerOutputReserve({ windowTokens: fullWindow, outputTokens: output, maxOutputTokens })
      // An OpenAI worker sends no more input than the root chat may, on either route.
      const window = providerId === 'openai' ? Math.min(fullWindow, openAIInputCapTokens(model, authMethod) + reserve) : fullWindow
      const contextBudget = workerContextBudget({ providerId, model, authMethod, windowTokens: window, outputReserveTokens: reserve })
      contextSources.capture(history, { providerId, model, authMethod })
      const compactionSettings = runtime.providerRuntimeSettings?.compaction || null
      const compactionRoute = compactionSettings
        ? await resolveCompactionRoute({
            settings: compactionSettings,
            chatRoute: { providerId, model, authMethod },
            getApiKey: (targetProviderId) => resolveWorkerCompactionApiKey({
              targetProviderId,
              selectedAuthMethod: compactionSettings?.model?.authMethod || '',
              runtime,
            }),
            getCapabilities: (targetProviderId, targetModel) => getCachedModelCapabilities(targetProviderId, targetModel),
            providerRuntimeSettings: runtime.providerRuntimeSettings,
          })
        : null
      const providerCount = context.providerCount !== undefined
        ? context.providerCount
        : { tools: tools || {}, requestContext }
      const compactionId = `compaction_${randomUUID()}`
      let activeEmitted = false
      const emitRunningCompaction = (active) => {
        if (active !== true || activeEmitted) return
        activeEmitted = true
        void Promise.resolve(onNotice?.({
          kind: 'context_compaction_running',
          ownerId: owner.id,
          turnId,
          payload: { compactionId },
        })).catch(() => {})
      }
      const result = await compactWorkerContext({ ...context, db, threadId: owner.id, projectId: projectId || runtime.projectId || '', activeTurnId: turnId,
        workingSetProjectRoot: context.workingSetProjectRoot || workingSetProjectRoot || '',
        modelLimit: window, contextBudget, activeToolDefinitions: tools || {},
        requestContext,
        onSummaryActive: emitRunningCompaction,
        onSummaryUsage: context.onSummaryUsage || runtime.onSummaryUsage || null,
        // The provider's "compact at" setting holds for the helpers on that provider too.
        configuredTriggerTokens: Number(runtime.providerRuntimeSettings?.[providerId]?.autoCompactTokenLimit) || 0,
        compactionRoute,
        spendingAlertUsd: compactionSettings?.spendingAlertUsd ?? null,
        providerCount,
        summaryModelLimits: { inputTokens: window, outputTokens: output },
        summarizer: runtime.compactionSummarizer,
        countAnchor: lastMeasured.get(routeKey({ providerId, model, authMethod })) || null,
      })
      // A compacted request extends no measured one.
      if (result.compaction?.compacted) lastMeasured.clear()
      const openAIClamped = providerId === 'openai' && window < fullWindow
      const breakdown = result.compaction?.tokenBreakdown?.after || result.compaction?.tokenBreakdown || null
      const routeMeta = {
        modelLimit: window,
        maxOutputTokens: named || output,
        source: openAIClamped ? 'openai_input_cap' : String(resolved.source || cached?.contextWindowSource || 'estimated'),
        limitProvenance: openAIClamped ? 'openai_input_cap' : String(resolved.provenance || resolved.source || 'estimated'),
        limitPrecision: openAIClamped ? 'exact' : String(resolved.precision || 'estimated'),
        contextBreakdown: breakdown,
      }
      routeWindowMeta.set(routeKey({ providerId, model, authMethod }), routeMeta)
      if (result.compaction?.compacted) {
        const afterTokens = Number(result.compaction.estimatedAfterTokens || result.compaction.inputTokens || 0)
        emitContextUsage(buildWorkerContextUsageSnapshot({
          providerId,
          modelId: model,
          authMethod,
          ...routeMeta,
          occupancyTokens: afterTokens > 0 ? afterTokens : null,
          occupancySource: 'estimated_history',
          occupancyConfidence: 'calibrated_estimate',
          occupancyProvenance: 'calibrated_estimate',
        }), { persist: true })
      }
      if (result.outgoingRequest) Object.assign(result.outgoingRequest, { contextBudget, ...(named ? { maxOutputTokens: named } : {}) })
      if (result.compaction?.compacted) {
        const compactionResult = {
          status: result.compaction.status || 'compacted',
          trigger: result.compaction.trigger || 'automatic',
          mode: result.compaction.mode || 'local',
          checkpointId: String(result.compaction.checkpointId || ''),
          summarizedSteps: Number(result.compaction.summarizedSteps || 0) || 0,
          estimatedBeforeTokens: Number(result.compaction.estimatedBeforeTokens || 0) || 0,
          estimatedAfterTokens: Number(result.compaction.estimatedAfterTokens || 0) || 0,
          ...(result.compaction.beforeCountSource ? { beforeCountSource: result.compaction.beforeCountSource } : {}),
          ...(result.compaction.afterCountSource ? { afterCountSource: result.compaction.afterCountSource } : {}),
          ...(result.compaction.preparedCounts ? { preparedCounts: result.compaction.preparedCounts } : {}),
          summaryText: String(result.compaction.summary || ''),
          summaryUsage: result.compaction.summaryLedger || null,
        }
        await onNotice?.({
          kind: 'context_compacted',
          ownerId: owner.id,
          turnId,
          payload: { compactionId, ...compactionResult, result: compactionResult },
        })
      } else if (activeEmitted && ['failed', 'blocked'].includes(result.status)) {
        await onNotice?.({
          kind: 'context_compaction_failed',
          ownerId: owner.id,
          turnId,
          payload: {
            compactionId,
            error: String(result.parentReport?.reason || result.compaction?.reason || result.status || 'failed'),
          },
        })
      }
      return result
    },
  }
}

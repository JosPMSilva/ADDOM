import { getCachedModelCapabilities } from '../api-clients/ai-provider-capability-probes.mjs'
import { resolveModelContextLimit } from '../../common/api-clients/model-context-limits.mjs'
import { readTaskList } from '../chat/task-list-state.mjs'
import { openAIInputCapTokens } from '../../common/api-clients/openai-input-cap.mjs'

function clean(value = '') {
  return String(value || '').trim()
}

function positiveInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function parseJson(value, fallback = null) {
  try { return JSON.parse(String(value || '')) } catch { return fallback }
}

function resolveWindowInfo({ providerId = '', modelId = '', authMethod = 'api_key', modelLimit = 0, maxOutputTokens = 0, source = '', limitProvenance = '', limitPrecision = '' } = {}) {
  const provider = clean(providerId).toLowerCase()
  const model = clean(modelId)
  const auth = clean(authMethod).toLowerCase() || 'api_key'
  const cached = provider && model ? getCachedModelCapabilities(provider, model, { authMethod: auth }) : null
  const resolved = provider && model
    ? resolveModelContextLimit(provider, model, { liveModel: cached ? { ...cached, id: model } : null, authMethod: auth })
    : { limitTokens: 0, maxOutputTokens: 0, source: 'estimated', provenance: 'estimated', precision: 'estimated' }
  const fullWindow = positiveInt(modelLimit) || positiveInt(cached?.contextWindowTokens) || positiveInt(resolved.limitTokens)
  const output = positiveInt(maxOutputTokens) || positiveInt(cached?.maxOutputTokens) || positiveInt(resolved.maxOutputTokens)
  const reserve = fullWindow > 0 ? Math.min(output || Math.floor(fullWindow / 4), Math.floor(fullWindow / 5)) : 0
  const openAICap = provider === 'openai' && fullWindow > 0 ? openAIInputCapTokens(model, auth) : 0
  const clamped = openAICap > 0 && (openAICap + reserve) < fullWindow
  const effectiveLimit = positiveInt(modelLimit) || (clamped ? (openAICap + reserve) : fullWindow)
  const resolvedProvenance = clean(limitProvenance) || (clamped ? 'openai_input_cap' : clean(resolved.provenance || resolved.source || 'estimated'))
  const resolvedSource = clean(source) || (clamped ? 'openai_input_cap' : clean(resolved.source || resolvedProvenance || 'estimated'))
  const resolvedPrecision = clean(limitPrecision) || (clamped ? 'exact' : clean(resolved.precision || 'estimated'))
  return {
    providerId: provider,
    modelId: model,
    authMethod: auth,
    modelLimit: effectiveLimit,
    maxOutputTokens: output,
    source: resolvedSource,
    limitProvenance: resolvedProvenance,
    limitPrecision: resolvedPrecision,
  }
}

export function buildWorkerContextUsageSnapshot({
  providerId = '',
  modelId = '',
  model = '',
  authMethod = 'api_key',
  modelLimit = 0,
  maxOutputTokens = 0,
  source = '',
  limitProvenance = '',
  limitPrecision = '',
  occupancyTokens = null,
  occupancySource = 'estimated_history',
  occupancyConfidence = 'rough_estimate',
  occupancyProvenance = '',
  providerVerifiedTokens = null,
  contextBreakdown = null,
  updatedAt = Date.now(),
} = {}) {
  const windowInfo = resolveWindowInfo({
    providerId,
    modelId: modelId || model,
    authMethod,
    modelLimit,
    maxOutputTokens,
    source,
    limitProvenance,
    limitPrecision,
  })
  if (!windowInfo.providerId && !windowInfo.modelId && !(windowInfo.modelLimit > 0)) return null
  const hasOccupancy = occupancyTokens !== null && occupancyTokens !== undefined && Number.isFinite(Number(occupancyTokens)) && Number(occupancyTokens) >= 0
  const used = hasOccupancy ? Math.max(0, Math.round(Number(occupancyTokens))) : 0
  const verified = providerVerifiedTokens !== null && providerVerifiedTokens !== undefined && Number.isFinite(Number(providerVerifiedTokens)) && Number(providerVerifiedTokens) > 0
    ? Math.round(Number(providerVerifiedTokens))
    : null
  const remaining = windowInfo.modelLimit > 0 && hasOccupancy ? Math.max(0, windowInfo.modelLimit - used) : 0
  const provenance = clean(occupancyProvenance) || (verified ? 'provider_reported' : clean(occupancyConfidence) || 'rough_estimate')
  return {
    providerId: windowInfo.providerId,
    modelId: windowInfo.modelId,
    authMethod: windowInfo.authMethod,
    modelLimit: windowInfo.modelLimit,
    maxOutputTokens: windowInfo.maxOutputTokens,
    threadOccupancyTokens: used,
    effectiveOccupancyTokens: used,
    contextOccupancyTokens: used,
    providerVerifiedThreadOccupancyTokens: verified,
    threadOccupancyAvailable: hasOccupancy,
    occupancyAvailable: hasOccupancy,
    threadOccupancySource: clean(occupancySource) || (verified ? 'provider_last_request' : 'estimated_history'),
    threadOccupancyConfidence: clean(occupancyConfidence) || (verified ? 'exact' : 'rough_estimate'),
    threadOccupancyProvenance: provenance,
    contextRemainingTokens: remaining,
    remainingTokens: remaining,
    source: windowInfo.source,
    limitProvenance: windowInfo.limitProvenance,
    limitPrecision: windowInfo.limitPrecision,
    ...(contextBreakdown && typeof contextBreakdown === 'object' ? { contextBreakdown } : {}),
    ...(!hasOccupancy && windowInfo.modelLimit > 0 ? { emptyThreadContextLeftFallback: true } : {}),
    updatedAt: positiveInt(updatedAt) || Date.now(),
  }
}

function readPersistedWorkerContextUsage(db, conversationId) {
  if (!db?.prepare || !clean(conversationId)) return null
  const ownerId = `agent-context:${clean(conversationId)}`
  try {
    const usageRow = db.prepare(`
      SELECT json_extract(source_json, '$.meta.contextUsage') AS usage_json
      FROM continuity_event_sources
      WHERE thread_id = ?
        AND json_extract(source_json, '$.kind') = 'runtime_diagnostics'
        AND json_extract(source_json, '$.meta.contextUsage') IS NOT NULL
      ORDER BY event_id DESC
      LIMIT 1
    `).get(ownerId)
    const parsedUsage = usageRow?.usage_json ? parseJson(usageRow.usage_json) : null
    if (parsedUsage && typeof parsedUsage === 'object') return parsedUsage

    const dispatchRow = db.prepare(`
      SELECT json_extract(source_json, '$.meta.contextDispatch') AS dispatch_json,
             created_at
      FROM continuity_event_sources
      WHERE thread_id = ?
        AND json_extract(source_json, '$.kind') = 'runtime_diagnostics'
        AND json_extract(source_json, '$.meta.contextDispatch') IS NOT NULL
      ORDER BY event_id DESC
      LIMIT 1
    `).get(ownerId)
    const dispatch = dispatchRow?.dispatch_json ? parseJson(dispatchRow.dispatch_json) : null
    if (dispatch && typeof dispatch === 'object' && positiveInt(dispatch.inputTokens) > 0) {
      return buildWorkerContextUsageSnapshot({
        providerId: dispatch.providerId,
        modelId: dispatch.model,
        authMethod: dispatch.authMethod || 'api_key',
        modelLimit: positiveInt(dispatch.contextBudget?.modelWindowTokens),
        occupancyTokens: positiveInt(dispatch.inputTokens),
        occupancySource: 'estimated_history',
        occupancyConfidence: 'calibrated_estimate',
        occupancyProvenance: 'calibrated_estimate',
        updatedAt: positiveInt(dispatchRow.created_at),
      })
    }
  } catch {
    return null
  }
  return null
}

export function readAgentConversationContextUsage({ db = null, conversationId = '', liveSnapshot = null, node = null } = {}) {
  const providerId = clean(node?.providerId).toLowerCase()
  const modelId = clean(node?.modelId)
  const routeMatches = (snapshot) => (
    snapshot && typeof snapshot === 'object'
    && (!providerId || clean(snapshot.providerId).toLowerCase() === providerId)
    && (!modelId || clean(snapshot.modelId) === modelId)
  )
  if (routeMatches(liveSnapshot)) return liveSnapshot
  const persisted = readPersistedWorkerContextUsage(db, conversationId)
  if (routeMatches(persisted)) return persisted
  if (liveSnapshot && typeof liveSnapshot === 'object') return liveSnapshot
  if (persisted && typeof persisted === 'object') return persisted
  if (providerId && modelId) {
    return buildWorkerContextUsageSnapshot({ providerId, modelId, occupancyTokens: null })
  }
  return null
}

export function readAgentConversationTaskList({ db = null, projectId = '', conversationId = '', taskListEnabled = true } = {}) {
  if (taskListEnabled === false || !db?.prepare || !clean(projectId) || !clean(conversationId)) return null
  try {
    const project = db.prepare('SELECT path FROM workspace_projects WHERE id = ?').get(clean(projectId))
    const projectFolder = clean(project?.path)
    if (!projectFolder) return null
    return readTaskList(projectFolder, { todoScopeKey: `moa:agent-context:${clean(conversationId)}` })
  } catch {
    return null
  }
}

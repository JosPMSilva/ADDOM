import { canonicalizeRegistryModelSelection } from '../../common/api-clients/model-registry.mjs'
import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'

const clean = value => String(value ?? '').trim()
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null
const REPLY_KINDS = new Set(['assistant_final', 'assistant_message', 'tool_pending'])
const NEXT_REQUEST_KINDS = new Set(['user_message', 'midturn_user_message', 'user_action'])
// Provider counts of the complete prompt of one request (see context-usage-provider-mapping).
const FULL_PROMPT_INPUT_METHODS = new Set(['provider_prompt_input_tokens', 'anthropic_prompt_input_raw_plus_cache'])
// Rows another route wrote since the last checkpoint are walked past, so a
// switch back finds this route's last measurement.
const MAX_ROWS_WALKED = 512

// One request the provider measured whole: its full prompt input beside the
// estimate of the same prepared request. Anything else measures nothing.
export function measuredRequest(meta = null) {
  const dispatch = meta?.dispatchEnvelope
  if (!meta || meta.spendOnly === true || meta.usageRefreshState || meta.providerUsageAvailable !== true) return null
  if (dispatch?.version !== 1 || dispatch.method !== 'dispatch_envelope_v1' || dispatch.scope !== 'full_request'
    || dispatch.usagePlane !== 'thread_context') return null
  if (meta.occupancySource !== 'provider_last_request' || !FULL_PROMPT_INPUT_METHODS.has(meta.occupancyMethod)) return null
  const providerTokens = positive(meta.providerOccupancyTokens), estimateTokens = positive(dispatch.inputTokens)
  if (!providerTokens || !estimateTokens) return null
  return { providerId: clean(dispatch.providerId), model: clean(dispatch.model), authMethod: clean(dispatch.authMethod) || 'api_key',
    providerTokens, estimateTokens, checkpointId: clean(dispatch.checkpointSelection?.checkpointId) }
}

const models = (providerId, model) => new Set([clean(model),
  clean(providerId) && clean(model) ? canonicalizeRegistryModelSelection(clean(providerId), clean(model)).modelId : ''].filter(Boolean))
export function sameCountRoute(a, b) {
  if (clean(a?.providerId) !== clean(b?.providerId) || (clean(a?.authMethod) || 'api_key') !== (clean(b?.authMethod) || 'api_key')) return false
  const wanted = models(b.providerId, b.model)
  return [...models(a.providerId, a.model)].some(model => wanted.has(model))
}

// The anchor's reply: the assistant answer or tool-call events its turn wrote
// after the usage row, before the next request of the thread.
function replyEventIds(db, threadId, usageRow, requestId) {
  const ids = []
  const rows = db.prepare(`SELECT * FROM chat_events WHERE thread_id = ? AND event_id > ?
    AND kind IN ('assistant_final', 'assistant_message', 'tool_pending', 'user_message', 'midturn_user_message', 'user_action', 'chat_usage')
    ORDER BY event_id ASC LIMIT 256`).all(threadId, usageRow.event_id)
  for (const row of rows) {
    if (NEXT_REQUEST_KINDS.has(row.kind)) break
    if (row.kind === 'chat_usage') {
      const next = mapEventRow(row)?.meta?.dispatchEnvelope?.requestId
      if (next && next !== requestId) break
      continue
    }
    if (REPLY_KINDS.has(row.kind) && String(row.turn_id || '') === String(usageRow.turn_id || '')) ids.push(Number(row.event_id))
  }
  return ids
}

// The newest request on this route that the provider measured since the
// thread's last checkpoint, with its reply. Requests on other routes are
// skipped: after a switch back, this route's last measurement still holds its
// part of the conversation. A checkpoint starts over. Read errors give null.
export function resolveThreadCountAnchor({ threadId = '', providerId = '', model = '', authMethod = '', db = null } = {}) {
  if (!clean(threadId) || !clean(providerId) || !clean(model)) return null
  const route = { providerId, model, authMethod }
  try {
    db ||= getDb()
    const rows = db.prepare(`SELECT * FROM chat_events WHERE thread_id = ? AND kind IN ('chat_usage', 'context_compacted')
      ORDER BY event_id DESC LIMIT ?`).all(clean(threadId), MAX_ROWS_WALKED)
    for (const row of rows) {
      const meta = mapEventRow(row)?.meta
      if (row.kind === 'context_compacted') {
        if (meta?.state === 'committed' || meta?.status === 'applied') return null
        continue
      }
      const measured = measuredRequest(meta)
      if (!measured || clean(meta.dispatchEnvelope.ownerId) !== clean(threadId) || !sameCountRoute(measured, route)) continue
      const usage = meta.usage || {}
      const requestId = meta.dispatchEnvelope.requestId
      return { eventId: Number(row.event_id), turnId: String(row.turn_id || ''), round: Number(meta.round) || 0, requestId,
        ...measured,
        outputTokens: count(meta.providerOutputTokens) ?? count(usage.outputTokens) ?? 0,
        reasoningTokens: count(meta.providerReasoningTokens) ?? count(usage.reasoningTokens) ?? 0,
        replyEventIds: replyEventIds(db, clean(threadId), row, requestId) }
    }
    return null
  } catch {
    return null
  }
}

import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { readPlanState } from './plan-runtime-state.mjs'

const PLAN_LIFECYCLE_EVENT_CHANNELS = Object.freeze({
  plan_document_ready: 'chat:plan-document-ready',
})

function structuredToolResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null
  if (result.event && typeof result.event === 'object') return result
  if (result.result && typeof result.result === 'object' && !Array.isArray(result.result)) return result.result
  return null
}

export function buildPlanLifecycleProjection(result, stepMeta = {}, fallbackThreadId = '') {
  const structured = structuredToolResult(result)
  const event = structured?.event
  const kind = String(event?.kind || '').trim().toLowerCase()
  if (!kind.startsWith('plan_')) return null
  const plan = structured?.plan && typeof structured.plan === 'object' ? structured.plan : {}
  const rawDocument = structured?.document && typeof structured.document === 'object'
    ? structured.document
    : (event?.document && typeof event.document === 'object' ? event.document : plan.document)
  const document = rawDocument && typeof rawDocument === 'object'
    ? {
        kind: String(rawDocument.kind || 'managed_plan').trim(),
        planId: String(rawDocument.planId || event.planId || plan.planId || '').trim(),
        filePath: String(rawDocument.filePath || '').trim(),
        revision: Number(rawDocument.revision || event.revision || plan.revision || 0) || 0,
        // The ledger keeps the written text, so a compacted context can carry the plan's steps.
        ...(kind === 'plan_document_ready' && typeof rawDocument.content === 'string' ? { text: rawDocument.content } : {}),
      }
    : null
  const payload = {
    ...stepMeta,
    kind,
    planId: String(event.planId || plan.planId || '').trim(),
    revision: Number(event.revision || plan.revision || 0) || 0,
    lifecycle: String(plan.lifecycle || '').trim(),
    projectRoot: String(plan.project || '').trim(),
    threadId: String(plan.threadId || fallbackThreadId || '').trim(),
    ...(document ? { document } : {}),
    ...(String(plan.planId || '').trim() ? { plan: structuredClone(plan) } : {}),
  }
  if (!payload.planId || !payload.threadId) return null
  return {
    kind,
    channel: PLAN_LIFECYCLE_EVENT_CHANNELS[kind] || 'chat:plan-lifecycle-event',
    payload,
  }
}

export function commitPlanLifecycleProjection({
  result, stepMeta, threadId, isError, decision, persistTimelineEvent, send,
} = {}) {
  if (isError || String(decision || '').trim().toLowerCase() !== 'approved') return null
  const projection = buildPlanLifecycleProjection(result, stepMeta, threadId)
  if (!projection) return null
  commitProjectedTimelineEvent({
    persistTimelineEvent,
    send,
    kind: projection.kind,
    options: {
      role: 'assistant',
      content: projection.kind === 'plan_document_ready'
        ? 'Managed plan ready for review.'
        : 'Managed plan lifecycle updated.',
      meta: projection.payload,
    },
    channel: projection.channel,
    payload: projection.payload,
  })
  return projection
}

// A typed plan action is transcript-quiet: its prompt asks for no user-facing answer, the plan card
// is the review surface, and any closing text is dropped. That holds only once the action settled:
// its lifecycle tool moved the plan on (the direction finalized, the draft or the revision written).
// A turn that ends before that commits like any turn, so its text is kept, or a blank end is the
// no-output error, never a quiet "completed".
export function planActionSettled(planAction = null, { projectFolder = '', threadId = '' } = {}) {
  if (!planAction?.planId) return false
  let plan
  try {
    plan = readPlanState(projectFolder, { threadId, planId: planAction.planId }).plan
  } catch {
    return false
  }
  if (plan?.planId !== planAction.planId) return false
  if (planAction.kind === 'draft_plan') return plan.lifecycle !== 'drafting'
  if (planAction.kind === 'revise_plan') {
    const submission = plan.review?.submission
    return !(plan.lifecycle === 'revising' && submission?.status === 'pending' && submission.requestId === planAction.requestId)
  }
  if (planAction.kind === 'synthesize_direction') {
    const synthesis = plan.direction?.synthesis
    return !(plan.direction?.stage === 'synthesizing' && synthesis?.status === 'pending' && synthesis.requestId === planAction.requestId)
  }
  return false
}

const PLAN_CARD_TOOLS = new Set(['plan_direction_update', 'plan_direction_finalize', 'plan_document_write'])

// A turn whose last step put up the plan's card (its questions, its direction or the plan itself) has
// answered there, so ending without words after it is no missing answer.
export function planCardEndsTurn(turnToolResults = []) {
  const last = Array.isArray(turnToolResults) ? turnToolResults.at(-1) : null
  return PLAN_CARD_TOOLS.has(String(last?.toolName || '').trim().toLowerCase())
    && last.isError !== true && String(last.decision || '').trim().toLowerCase() === 'approved'
}

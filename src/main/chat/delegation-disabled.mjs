import crypto from 'node:crypto'
import { buildDelegationErrorEnvelope } from '../moa/delegation-summary.mjs'
import { emitDelegationToolResult } from '../moa/delegation-tool-result.mjs'
import { buildDelegationCancelledPayload } from './moa-tool-flow-support.mjs'
import { createMoaEventEmitter } from './moa-event-persistence.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { trimText } from './tool-event-mapper.mjs'

// A state query, before route discovery, input planning, approvals or execution.
export function declineDisabledDelegation({ tc, toolInput, moaPolicy, activeThreadId, activeTurnId, providerId = '', model = '',
  stepId, stepSequence, stepStartedAt, history, turnToolResults, send, persistTimelineEvent }) {
  const delegationInput = { taskCount: 0 }
  const executingPayload = { threadId: activeThreadId, turnId: activeTurnId, stepId,
    sequence: stepSequence, startedAt: stepStartedAt, toolName: tc.name, toolInput: delegationInput }
  commitProjectedTimelineEvent({ persistTimelineEvent, send, kind: 'tool_executing',
    options: { role: 'assistant', content: 'Checking the agent delegation setting.', meta: executingPayload },
    channel: 'chat:tool-executing', payload: executingPayload })
  const delegationEnvelope = buildDelegationErrorEnvelope({
    delegationId: crypto.randomUUID(), threadId: activeThreadId, turnId: activeTurnId, stepId,
    policy: moaPolicy, tasks: [], status: 'cancelled', executedTaskCount: 0,
    errors: [{ code: 'delegation_disabled', taskId: '', message:
      'Agent delegation is off in Settings > Agents, so no agent started. Answer yourself; say the setting prevented agents in the answer\'s language. Do not start agents any other way or credit your work to agents.' }],
  })
  createMoaEventEmitter({ send, persistTimelineEvent, activeThreadId, activeTurnId, stepId, stepSequence })(
    'moa:delegation-done', buildDelegationCancelledPayload({ delegationEnvelope, stepStartedAt }))
  emitDelegationToolResult({ tc, toolInput, delegationInput, delegationEnvelope, delegationIsError: false,
    providerId, model,
    decision: 'denied', denyReason: 'delegation_disabled', activeThreadId, activeTurnId, stepId,
    stepSequence, stepStartedAt, history, turnToolResults, send, persistTimelineEvent, trimText })
  return { handled: true, toolResult: delegationEnvelope.text, toolIsError: false }
}

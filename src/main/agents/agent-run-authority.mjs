import { randomUUID } from 'node:crypto'
import { deepFreeze, validateInternalId } from '../../common/agents/agent-contract-utils.mjs'
import { validateAgentRun } from '../../common/agents/agent-run-contract.mjs'
import { assertNewerDelegationPolicy, validateDelegationPolicy, checkDelegationAdmission, isEffortWithin, lowerEffort, routeLimitEffort } from '../../common/agents/agent-delegation-grant.mjs'
import { applyAgentRunParticipantsCommand, countExtraParticipants, createAgentRunParticipants } from '../../common/agents/agent-run-participants.mjs'

const TERMINAL = new Set(['completed', 'failed', 'cancelled'])
// Managed nodes persist the resolved route under metadata; roles carry it directly.
const nodeRole = node => ({ agentDefinition: node?.metadata?.agentDefinition || node?.agentDefinition,
  reasoningEffort: node?.reasoningEffort ?? node?.metadata?.agentDefinition?.reasoningEffort ?? node?.agentDefinition?.reasoningEffort })

/** A run's delegation grant and the helpers working under it; a continuation run reads its owner's. */
export function createAgentRunAuthority({ db, eventStore, now = Date.now }) {
  function readRun(runId) {
    validateInternalId(runId, 'runId')
    const row = db.prepare('SELECT contract_json FROM agent_runs WHERE id = ?').get(runId)
    if (!row) throw new TypeError(`Delegation run ${runId} not found`)
    return validateAgentRun(JSON.parse(row.contract_json))
  }

  function resolveOwner(runId, { allowUninitialized = false } = {}) {
    const source = readRun(runId)
    const owner = readRun(source.authorityOwnerRunId || source.id)
    if (owner.authorityOwnerRunId && owner.authorityOwnerRunId !== owner.id) throw new TypeError('authority owner cycle or indirect reference')
    if (source.projectId !== owner.projectId || source.threadId !== owner.threadId) throw new TypeError('authority owner scope mismatch')
    if (source.id !== owner.id) {
      const participantId = source.authoritySourceConversationId
      const binding = db.prepare('SELECT 1 FROM agent_node_conversation_bindings WHERE run_id = ? AND conversation_id = ?')
        .get(owner.id, participantId)
      if (!binding || !owner.participantLedger?.participants.some(row => row.participantId === participantId)) {
        throw new TypeError('authority owner conversation participant is not bound')
      }
    }
    if (!owner.delegationPolicy) throw new TypeError('run has no stored delegation authority')
    if (!owner.participantLedger && !allowUninitialized) throw new TypeError('run participants are not initialized')
    return { source, owner }
  }

  function getForRun({ runId }) {
    const { source, owner } = resolveOwner(runId)
    return deepFreeze({ runId: source.id, ownerRunId: owner.id, delegationPolicy: owner.delegationPolicy,
      consumedExtraAgents: countExtraParticipants(owner.participantLedger),
      authorityRevision: owner.delegationPolicy.authorityRevision })
  }

  function getParticipantForRun({ runId, participantId }) {
    validateInternalId(participantId, 'participantId')
    const { owner } = resolveOwner(runId)
    const participant = owner.participantLedger.participants.find(row => row.participantId === participantId)
    if (!participant) throw new TypeError('run participant is not admitted')
    return deepFreeze(JSON.parse(JSON.stringify(participant)))
  }

  function getParticipantForNode({ runId, nodeId }) {
    validateInternalId(nodeId, 'nodeId')
    const binding = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE run_id = ? AND node_id = ?').get(runId, nodeId)
    if (!binding) throw new TypeError('run node has no owned conversation binding')
    return getParticipantForRun({ runId, participantId: binding.conversation_id })
  }

  function participantsDraft(owner, participantLedger) {
    return { eventId: randomUUID(), runId: owner.id, nodeId: owner.rootNodeId, parentNodeId: null,
      attemptId: null, providerEventId: null, providerCorrelationKey: null,
      kind: 'agent_run_participants_updated', idempotencyKey: `${owner.id}:participants:${participantLedger.revision}`,
      payload: { participantLedger }, createdAt: now() }
  }

  /** The helper's work for this attempt is over; a follow-up or retry resumes the same row. */
  function finishParticipant({ runId, nodeId }) {
    return eventStore.withTransaction(() => {
      const { owner } = resolveOwner(runId)
      const participantId = getParticipantForNode({ runId, nodeId }).participantId
      const next = applyAgentRunParticipantsCommand(owner.participantLedger, { type: 'finish', participantId })
      if (next.revision !== owner.participantLedger.revision) eventStore.appendMany([participantsDraft(owner, next)])
    }, { requireOuter: true })
  }

  // Internal server action: call only after the existing delegation/effort approval pipeline authorizes this exact snapshot.
  function updateDelegationPolicy({ runId, delegationPolicy }) {
    return eventStore.withTransaction(() => {
      const { source, owner } = resolveOwner(runId)
      const activeContinuation = source.id !== owner.id && !TERMINAL.has(source.status) && TERMINAL.has(owner.status)
      if (TERMINAL.has(source.status) || (TERMINAL.has(owner.status) && !activeContinuation)) throw new TypeError('terminal delegation cannot be raised')
      const next = validateDelegationPolicy(delegationPolicy)
      assertNewerDelegationPolicy(owner.delegationPolicy, next)
      eventStore.appendMany([{ eventId: randomUUID(), runId: owner.id, nodeId: owner.rootNodeId, parentNodeId: null,
        attemptId: null, providerEventId: null, providerCorrelationKey: null, kind: 'agent_run_delegation_updated',
        idempotencyKey: `${owner.id}:delegation:${next.authorityRevision}`,
        payload: { delegationPolicy: next, ...(activeContinuation ? { sourceRunId: source.id } : {}) }, createdAt: now() }])
      return getForRun({ runId })
    }, { requireOuter: true })
  }

  function conversationBinding(nodeId) {
    return db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?').get(nodeId)?.conversation_id
  }

  function admissionDrafts(input) {
    if (!db.inTransaction) throw new TypeError('delegation admission requires the ownership transaction')
    const { node, parent, attempt, admissionKind, participantId, branchTaskId } = input
    validateInternalId(participantId, 'participantId')
    if (node.runId !== attempt.runId || attempt.nodeId !== node.id || parent?.id !== node.parentNodeId) {
      throw new TypeError('delegation admission node/attempt/parent scope mismatch')
    }
    const { source, owner } = resolveOwner(node.runId, { allowUninitialized: admissionKind === 'initial' })
    // A stopped or failed run admits no new helpers, but its helpers can still be continued, as a
    // completed run's can: a stop, a quit or a restart must not cut a helper off its conversation.
    if (TERMINAL.has(source.status) || (admissionKind !== 'followup' && ['failed', 'cancelled'].includes(owner.status))) {
      throw new TypeError('delegation execution run is terminal')
    }
    if (admissionKind === 'initial' && source.id !== owner.id) throw new TypeError('continuations cannot mint initial participants')
    let ledger = owner.participantLedger
    if (!ledger) {
      if (source.id !== owner.id || admissionKind !== 'initial') throw new TypeError('run participants are not initialized')
      if (TERMINAL.has(owner.status)) throw new TypeError('authority owner run is terminal')
      ledger = createAgentRunParticipants({ runId: owner.id })
    }
    const existing = ledger.participants.find(row => row.participantId === participantId)
    let childDepth = 1
    let parentDepth = 0
    if (admissionKind === 'initial') {
      const branch = owner.delegationPolicy.branches.find(row => row.taskId === branchTaskId)
      const count = ledger.participants.filter(row => row.admissionKind === 'initial' && row.branchTaskId === branchTaskId).length
      if (!branch || count >= branch.copies || existing) throw new TypeError('initial branch participant limit or identity mismatch')
      if (parent.id !== source.rootNodeId) throw new TypeError('initial admission requires the run root')
    } else if (admissionKind === 'extra') {
      const parentId = conversationBinding(parent.id)
      const parentParticipant = ledger.participants.find(row => row.participantId === parentId)
      if (!parentParticipant || parentParticipant.branchTaskId !== branchTaskId || parentParticipant.status !== 'live') {
        throw new TypeError('extra admission parent/branch participant mismatch')
      }
      parentDepth = parentParticipant.logicalDepth
      childDepth = parentDepth + 1
    } else if (['followup', 'retry'].includes(admissionKind)) {
      if (!existing || existing.branchTaskId !== branchTaskId) throw new TypeError('follow-up participant or branch mismatch')
      const bound = db.prepare('SELECT 1 FROM agent_node_conversation_bindings WHERE conversation_id = ? AND run_id = ?')
        .get(participantId, owner.id)
      if (!bound) throw new TypeError('follow-up conversation is not owned by this run')
      if (admissionKind === 'retry' && conversationBinding(node.id) !== participantId) throw new TypeError('retry participant identity mismatch')
      if (admissionKind === 'followup') {
        const claim = input.conversationClaim
        const lease = claim && db.prepare('SELECT 1 FROM agent_mailbox_entries WHERE id = ? AND conversation_id = ? AND delivery_lease_id = ?')
          .get(claim.mailbox?.id, participantId, claim.leaseId)
        if (!lease || claim.turn?.conversationId !== participantId) throw new TypeError('follow-up conversation claim is not owned')
      }
      childDepth = existing.logicalDepth
    } else throw new TypeError('admission_unclassified')
    if (['initial', 'extra'].includes(admissionKind) && participantId !== `conversation:${node.id}`) {
      throw new TypeError('new participant must match its canonical conversation identity')
    }
    if (input.logicalDepth !== undefined && admissionKind === 'extra' && input.logicalDepth !== parentDepth) {
      throw new TypeError('logical depth differs from the owning participant')
    }
    const effectiveEffort = routeLimitEffort(nodeRole(node))
    if (input.effectiveEffort !== undefined && input.effectiveEffort !== effectiveEffort) {
      throw new TypeError('effective effort differs from the admitted route')
    }
    if (admissionKind !== 'extra') {
      const branch = owner.delegationPolicy.branches.find(row => row.taskId === branchTaskId)
      let ceiling = branch?.effortCeiling
      if (existing) {
        const original = db.prepare('SELECT nodes.contract_json FROM agent_nodes nodes JOIN agent_node_conversation_bindings binding ON binding.node_id = nodes.id WHERE binding.conversation_id = ? AND binding.run_id = ? ORDER BY nodes.created_at, nodes.id LIMIT 1')
          .get(participantId, owner.id)
        if (!original) throw new TypeError('continuation original participant not found')
        const first = JSON.parse(original.contract_json)
        // On its first route a helper stays at the effort it ran at. A helper moved to another model
        // is held to the effort first asked for it: the first route's limit says nothing about this one.
        const moved = first.providerId !== node.providerId || first.modelId !== node.modelId
        ceiling = moved ? lowerEffort(branch?.requestedEffort, nodeRole(first).agentDefinition?.requestedReasoningEffort)
          : lowerEffort(ceiling, routeLimitEffort(nodeRole(first)))
      }
      if (!branch || !isEffortWithin(effectiveEffort, ceiling)) {
        throw Object.assign(new TypeError(`This helper would run at ${effectiveEffort || 'its provider default'} reasoning, above the ${ceiling || 'provider default'} its task was granted. Continue it at ${ceiling || 'the default'} or lower, or start a new helper.`), { code: 'effort_above_request' })
      }
    }
    const admission = checkDelegationAdmission({ delegationPolicy: owner.delegationPolicy,
      consumedExtraAgents: countExtraParticipants(ledger),
      node: { ...parent, agentDefinition: { ...nodeRole(parent).agentDefinition, reasoningEffort: routeLimitEffort(nodeRole(parent)) } },
      parentTask: { branch_task_id: branchTaskId }, logicalDepth: parentDepth, admissionKind,
      requestedEffort: input.requestedEffort ?? nodeRole(node).agentDefinition?.requestedReasoningEffort ?? '',
      effectiveEffort })
    if (!admission.ok) throw Object.assign(new TypeError(`delegation admission refused: ${admission.reason}`),
      { code: 'AGENT_RUN_DELEGATION_ADMISSION_REJECTED', reason: admission.reason })
    const next = applyAgentRunParticipantsCommand(ledger, existing
      ? { type: 'resume', participantId }
      : { type: 'admit', participantId, admissionKind, branchTaskId, logicalDepth: childDepth })
    // A new run's first admission records the record itself; later ones only when it changes.
    return !owner.participantLedger || next.revision !== owner.participantLedger.revision
      ? [participantsDraft(owner, next)] : []
  }

  return Object.freeze({ getForRun, getParticipantForRun, getParticipantForNode, finishParticipant, updateDelegationPolicy, admissionDrafts })
}

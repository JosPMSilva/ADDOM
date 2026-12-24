import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createAgentScheduler } from '../../src/main/agents/agent-scheduler.mjs'
import { createAgentRunService } from '../../src/main/agents/agent-run-service.mjs'
import { createAgentRunAuthority } from '../../src/main/agents/agent-run-authority.mjs'
import { createManagedChildConversationOwnership, createManagedContinuationOwnership } from '../../src/main/agents/agent-managed-conversation-ownership.mjs'
import { createAgentConversationRepository } from '../../src/main/agents/agent-conversation-repository.mjs'
import { createAgentConversationMailboxService } from '../../src/main/agents/agent-conversation-mailbox-service.mjs'
import { createManagedConversationContinuation } from '../../src/main/agents/agent-managed-followup.mjs'
import { rebuildAgentRunProjection } from '../../src/main/agents/agent-event-projector.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'
import { AGENT_TEST_TIMESTAMP as TS, makeAgentRun, makeAgentNode, makeAgentAttempt, makeAgentEventDraft, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

const now = () => TS + 1000
const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'branch-a', reasoning_effort: 'low', effective_effort: 'low' },
  { task_id: 'branch-b', reasoning_effort: 'low', effective_effort: 'low' }], requestedStep: 'plus_1', settingStep: 'plus_1' })
const participant = (f, id) => f.repository.getRunGraph('run_01').run.participantLedger.participants.find(row => row.participantId === id)

function fixture({ grant = delegationPolicy, limitOverrides = {} } = {}) {
  const db = new Database(':memory:')
  runMigrations(db)
  seedAgentWorkspace(db)
  const events = createAgentEventStore(db)
  const repository = createAgentRunRepository(db)
  events.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high',
    run: makeAgentRun({ delegationPolicy: grant,
      budgetSnapshot: { ...makeAgentRun().budgetSnapshot, ...limitOverrides } }), rootNode: makeAgentNode() }, { attemptId: null }))
  const scheduler = createAgentScheduler(db, { now })
  const service = createAgentRunService(db, { eventStore: events, repository, scheduler, now })
  const authority = createAgentRunAuthority({ db, eventStore: events, now })
  const conversations = createAgentConversationRepository(db)
  function queue(id, { admissionKind = 'initial', branchTaskId = 'branch-a', parentId = 'agent_root',
    logicalDepth, participantId = `conversation:${id}`, createOwnership = null,
    effectiveEffort = 'low', recordedEffort = effectiveEffort, includeLimitEffort = true, limitEffort = recordedEffort } = {}) {
    const node = makeAgentNode({ id, parentNodeId: parentId, taskId: branchTaskId,
      depth: parentId === 'agent_root' ? 1 : 2, branchPath: parentId === 'agent_root' ? ['agent_root', id] : ['agent_root', parentId, id],
      metadata: { agentDefinition: { reasoningEffort: recordedEffort, requestedReasoningEffort: 'low',
        ...(includeLimitEffort ? { limitEffort } : {}) } } })
    const attempt = makeAgentAttempt(id, { status: 'queued', startedAt: null })
    const graph = repository.getRunGraph('run_01')
    const parent = graph.nodes.find(row => row.id === parentId)
    return service.queueAttempt({ node, attempt, ownershipEvents: [], schedulerEntry: {
      attemptId: attempt.id, nodeId: id, parentNodeId: parentId, runId: 'run_01', projectId: 'project_01', threadId: 'thread_01',
      providerId: node.providerId, depth: node.depth, createdAt: TS,
    }, admissionDrafts: context => {
      assert.equal(db.inTransaction, true)
      return authority.admissionDrafts({ ...context, admissionKind, participantId, branchTaskId, logicalDepth,
        requestedEffort: 'low', effectiveEffort })
    }, createOwnership: createOwnership || createManagedChildConversationOwnership({ node, attempt, graph, parent,
      owner: { nodeId: parentId }, task: { instruction: 'Review.' }, createdAt: TS, conversationRepository: conversations }) })
  }
  return { db, events, repository, authority, service, scheduler, conversations, queue }
}

test('the first admission records the participants with the child, and a rebuild reads the same authority', () => {
  const f = fixture()
  try {
    const seen = []
    f.events.subscribe(events => {
      assert.equal(f.db.inTransaction, false)
      assert.ok(f.scheduler.get('attempt_child-a_1'))
      seen.push(...events)
    })
    f.queue('child-a')
    assert.ok(seen.some(event => event.kind === 'agent_run_participants_updated' && event.nodeId === 'agent_root'))
    assert.ok(seen.some(event => event.kind === 'agent_attempt_queued'))
    const snapshot = f.authority.getForRun({ runId: 'run_01' })
    assert.equal(snapshot.ownerRunId, 'run_01')
    assert.equal(snapshot.consumedExtraAgents, 0)
    assert.equal(participant(f, 'conversation:child-a').status, 'live')
    rebuildAgentRunProjection(f.db, 'run_01')
    assert.deepEqual(f.authority.getForRun({ runId: 'run_01' }), snapshot)
  } finally { f.db.close() }
})

test('a finished helper starts no helpers until a retry or follow-up resumes it', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    f.authority.finishParticipant({ runId: 'run_01', nodeId: 'child-a' })
    assert.equal(participant(f, 'conversation:child-a').status, 'finished')
    assert.throws(() => f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a' }), /participant mismatch/)
    f.service.claimNext()
    f.service.failAttempt({ attemptId: 'attempt_child-a_1', errorSummary: 'Transient error', retryable: true })
    assert.equal(f.service.retryNode({ runId: 'run_01', nodeId: 'child-a', attemptId: 'retry-open',
 }).admitted, true)
    assert.equal(participant(f, 'conversation:child-a').status, 'live')
    assert.equal(f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a' }).admitted, true)
  } finally { f.db.close() }
})

test('an approved grant overrides lifetime profile fan-out only through atomic admission', () => {
  const f = fixture({ limitOverrides: { maxFanOut: 1 } })
  try {
    f.queue('child-a')
    const next = { ...resolveDelegationPolicy({ tasks: [{ task_id: 'branch-a', reasoning_effort: 'low', effective_effort: 'low' },
      { task_id: 'branch-b', reasoning_effort: 'low', effective_effort: 'low' }], requestedStep: 'plus_2', settingStep: 'plus_2' }), authorityRevision: 2 }
    f.authority.updateDelegationPolicy({ runId: 'run_01', delegationPolicy: next })
    assert.equal(f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a' }).admitted, true)
    assert.equal(f.queue('extra-b', { admissionKind: 'extra', parentId: 'child-a' }).admitted, true)
    const before = f.authority.getForRun({ runId: 'run_01' })
    assert.equal(before.consumedExtraAgents, 2)
    assert.throws(() => f.queue('extra-c', { admissionKind: 'extra', parentId: 'child-a' }), /total_limit/)
    assert.deepEqual(f.authority.getForRun({ runId: 'run_01' }), before)
    assert.equal(f.scheduler.list({ runId: 'run_01' }).length, 3)
    assert.equal(f.repository.getRunGraph('run_01').nodes.some(node => node.id === 'extra-c'), false)
    assert.equal(f.conversations.getConversationBindingForNode('extra-c'), null)
  } finally { f.db.close() }
})

test('a queue-cap refusal discards the staged admission and all ownership and notifications', () => {
  const f = fixture({ limitOverrides: { maxQueuedNodes: 1 } })
  try {
    f.queue('child-a')
    const before = f.authority.getForRun({ runId: 'run_01' })
    const notifications = []
    f.events.subscribe(events => notifications.push(...events))
    const refused = f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a' })
    assert.deepEqual(refused, { admitted: false, reason: 'max_queued_nodes' })
    assert.deepEqual(f.authority.getForRun({ runId: 'run_01' }), before)
    assert.equal(f.scheduler.list({ runId: 'run_01' }).length, 1)
    assert.equal(f.repository.getRunGraph('run_01').nodes.some(node => node.id === 'extra-a'), false)
    assert.equal(f.conversations.getConversationBindingForNode('extra-a'), null)
    assert.equal(notifications.length, 0)
  } finally { f.db.close() }
})

test('a failed first admission leaves no participants, and the next one records them', () => {
  const f = fixture()
  try {
    const receipts = f.db.prepare('SELECT COUNT(*) AS n FROM agent_event_receipts').get().n
    const seen = []
    f.events.subscribe(events => seen.push(...events))
    assert.throws(() => f.queue('child-a', { createOwnership: () => { throw new Error('ownership failed') } }), /ownership failed/)
    assert.throws(() => f.authority.getForRun({ runId: 'run_01' }), /not initialized/)
    assert.equal(f.scheduler.get('attempt_child-a_1'), null)
    assert.equal(f.repository.getRunGraph('run_01').nodes.length, 1)
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM agent_event_receipts').get().n, receipts)
    assert.equal(seen.length, 0)
    f.queue('child-a')
    assert.equal(participant(f, 'conversation:child-a').admissionKind, 'initial')
  } finally { f.db.close() }
})

test('two extra admissions use the fresh committed count, so the second cannot reuse plus_1', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a', logicalDepth: 1 })
    assert.equal(f.authority.getForRun({ runId: 'run_01' }).consumedExtraAgents, 1)
    assert.throws(() => f.queue('extra-b', { admissionKind: 'extra', parentId: 'child-a', logicalDepth: 1 }), /total_limit/)
    assert.equal(f.authority.getForRun({ runId: 'run_01' }).consumedExtraAgents, 1)
    assert.equal(f.repository.getRunGraph('run_01').nodes.length, 3)
  } finally { f.db.close() }
})

test('a durable continuation producer passes its existing owner, branch, effort and logical participant into dispatch', async () => {
  const f = fixture()
  try {
    f.queue('child-a')
    f.authority.finishParticipant({ runId: 'run_01', nodeId: 'child-a' })
    const mailbox = createAgentConversationMailboxService({ repository: f.conversations, now })
    mailbox.transitionTurn({ conversationId: 'conversation:child-a', turnId: 'agent_turn:attempt_child-a_1', status: 'completed' })
    let dispatched
    let nextId = 0
    const continuation = createManagedConversationContinuation({ conversationRepository: f.conversations, conversationMailbox: mailbox,
      getRunGraph: f.repository.getRunGraph, runAuthority: f.authority, now, idFactory: prefix => `${prefix}_${++nextId}`,
      executeTaskGraph: async input => { dispatched = input; return { runId: 'continued' } } })
    await continuation({ conversationId: 'conversation:child-a', text: 'Continue.', role: { name: 'Reviewer', reasoningEffort: 'low' } })
    assert.equal(dispatched.authorityOwnerRunId, 'run_01')
    assert.equal(dispatched.authoritySourceConversationId, 'conversation:child-a')
    assert.deepEqual(dispatched.delegationPolicy, delegationPolicy)
    assert.equal(dispatched.tasks[0].admissionKind, 'followup')
    assert.equal(dispatched.tasks[0].participantId, 'conversation:child-a')
    assert.equal(dispatched.tasks[0].branchTaskId, 'branch-a')
    assert.equal(dispatched.tasks[0].logicalDepth, 1)
    assert.equal(dispatched.tasks[0].task.reasoning_effort, 'low')
    assert.equal(dispatched.tasks[0].task.branch_task_id, 'branch-a')
  } finally { f.db.close() }
})

test('a follow-up cannot invent a participant or use another branch identity', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    assert.throws(() => f.queue('fake', { admissionKind: 'followup' }), /participant|conversation/)
    assert.throws(() => f.queue('fake', { admissionKind: 'followup', participantId: 'conversation:child-a', branchTaskId: 'branch-b' }), /branch/)
    assert.equal(f.authority.getForRun({ runId: 'run_01' }).consumedExtraAgents, 0)
  } finally { f.db.close() }
})

test('getForRun refuses absent, cyclic and cross-thread owners; a bound continuation reads the original grant', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    assert.throws(() => f.authority.getForRun({ runId: 'missing' }), /not found/)
    const source = makeAgentRun({ id: 'run_02', rootNodeId: 'root_02', finalAuthorityNodeId: 'root_02',
      authorityOwnerRunId: 'run_01', authoritySourceConversationId: 'conversation:child-a', delegationPolicy })
    f.events.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high', run: source,
      rootNode: makeAgentNode({ id: 'root_02', rootNodeId: 'root_02', runId: 'run_02' }) },
    { runId: 'run_02', nodeId: 'root_02', attemptId: null, eventId: 'created-2', idempotencyKey: 'created-2' }))
    const lookup = f.authority.getForRun({ runId: 'run_02' })
    assert.equal(lookup.ownerRunId, 'run_01')
    assert.deepEqual(lookup.delegationPolicy, delegationPolicy)
    const update = values => f.db.prepare('UPDATE agent_runs SET contract_json = ? WHERE id = ?').run(JSON.stringify({ ...source, ...values }), 'run_02')
    update({ authorityOwnerRunId: 'absent' })
    assert.throws(() => f.authority.getForRun({ runId: 'run_02' }), /not found/)
    update({ threadId: 'another-thread' })
    assert.throws(() => f.authority.getForRun({ runId: 'run_02' }), /scope/)
    update({ authoritySourceConversationId: 'unbound' })
    assert.throws(() => f.authority.getForRun({ runId: 'run_02' }), /conversation|participant/)
    update({ authorityOwnerRunId: 'run_02' })
    assert.throws(() => f.authority.getForRun({ runId: 'run_02' }), /authority|owner|not initialized/)
  } finally { f.db.close() }
})

test('initial admission rechecks actual route effort and cannot let provider default bypass a low branch ceiling', () => {
  const f = fixture()
  try {
    for (const includeLimitEffort of [true, false]) {
      assert.throws(() => f.queue('child-a', { effectiveEffort: '', includeLimitEffort }), { code: 'effort_above_request' })
      assert.throws(() => f.queue('child-a', { effectiveEffort: 'low', recordedEffort: 'high', includeLimitEffort }), /differs from the admitted route/)
    }
    assert.equal(f.repository.getRunGraph('run_01').nodes.length, 1)
  } finally { f.db.close() }
})

test('initial low/none admission reads persisted reasoning effort without a limitEffort or top-level effort', () => {
  for (const effort of ['low', 'none']) {
    const f = fixture()
    try {
      assert.equal(f.queue('child-a', { effectiveEffort: effort, includeLimitEffort: false }).admitted, true)
      const node = f.repository.getRunGraph('run_01').nodes.find(row => row.id === 'child-a')
      assert.equal(node.reasoningEffort, undefined)
      assert.equal(node.metadata.agentDefinition.limitEffort, undefined)
      assert.equal(node.metadata.agentDefinition.reasoningEffort, effort)
    } finally { f.db.close() }
  }
})

test('an explicitly enforced limitEffort remains authoritative over the persisted requested effort', () => {
  const f = fixture()
  try {
    assert.equal(f.queue('child-a', { effectiveEffort: 'none', recordedEffort: 'high', limitEffort: 'none' }).admitted, true)
  } finally { f.db.close() }
})

test('a persisted low parent without limitEffort cannot admit a medium child under a high branch', () => {
  const grant = resolveDelegationPolicy({ tasks: [{ task_id: 'branch-a', reasoning_effort: 'high', effective_effort: 'high' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' })
  const f = fixture({ grant })
  try {
    f.queue('child-a', { includeLimitEffort: false })
    assert.throws(() => f.queue('extra-a', { parentId: 'child-a', logicalDepth: 1, admissionKind: 'extra',
      effectiveEffort: 'medium', includeLimitEffort: false }), /effort_above_parent/)
    assert.equal(f.authority.getForRun({ runId: 'run_01' }).consumedExtraAgents, 0)
  } finally { f.db.close() }
})

test('a retry retains the original persisted low effort ceiling when its branch permits high and limitEffort is absent', () => {
  const grant = resolveDelegationPolicy({ tasks: [{ task_id: 'branch-a', reasoning_effort: 'high', effective_effort: 'high' }] })
  const f = fixture({ grant })
  try {
    f.queue('child-a', { includeLimitEffort: false })
    const graph = f.repository.getRunGraph('run_01')
    const original = graph.nodes.find(row => row.id === 'child-a')
    const node = { ...original, metadata: { agentDefinition: { reasoningEffort: 'medium' } } }
    assert.throws(() => f.events.withTransaction(() => f.authority.admissionDrafts({ node,
      parent: graph.nodes.find(row => row.id === node.parentNodeId), attempt: makeAgentAttempt(node.id, { id: 'retry-medium' }),
      admissionKind: 'retry', participantId: 'conversation:child-a', branchTaskId: 'branch-a',
      effectiveEffort: 'medium' }), { requireOuter: true }), { code: 'effort_above_request' })
  } finally { f.db.close() }
})

test('a retry resumes its bound participant without spending another extra slot or resetting logical depth', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    f.queue('extra-a', { admissionKind: 'extra', parentId: 'child-a', logicalDepth: 1 })
    f.authority.finishParticipant({ runId: 'run_01', nodeId: 'extra-a' })
    const graph = f.repository.getRunGraph('run_01')
    const node = graph.nodes.find(row => row.id === 'extra-a')
    const parent = graph.nodes.find(row => row.id === 'child-a')
    f.events.withTransaction(() => {
      f.events.appendMany(f.authority.admissionDrafts({ node, parent, attempt: makeAgentAttempt(node.id, { id: 'retry-a' }),
        admissionKind: 'retry', participantId: 'conversation:extra-a', branchTaskId: 'branch-a', effectiveEffort: 'low' }))
    }, { requireOuter: true })
    assert.equal(f.authority.getForRun({ runId: 'run_01' }).consumedExtraAgents, 1)
    const row = participant(f, 'conversation:extra-a')
    assert.equal(row.logicalDepth, 2)
    assert.equal(row.status, 'live')
  } finally { f.db.close() }
})

test('queue refuses an unmanaged surrounding transaction and replaying an admitted attempt changes nothing', () => {
  const f = fixture()
  try {
    assert.throws(() => f.db.transaction(() => f.queue('child-a'))(), /outer|managed.*transaction/)
    assert.equal(f.repository.getRunGraph('run_01').nodes.length, 1)
    f.queue('child-a')
    const before = f.repository.getRunGraph('run_01').run.participantLedger
    assert.equal(f.queue('child-a').replayed, true)
    assert.deepEqual(f.repository.getRunGraph('run_01').run.participantLedger, before)
  } finally { f.db.close() }
})

test('a claimed continuation of a completed run resumes its original participant without another allowance', () => {
  const f = fixture()
  try {
    f.queue('child-a')
    f.authority.finishParticipant({ runId: 'run_01', nodeId: 'child-a' })
    const mailbox = createAgentConversationMailboxService({ repository: f.conversations, now })
    const conversationId = 'conversation:child-a'
    mailbox.transitionTurn({ conversationId, turnId: 'agent_turn:attempt_child-a_1', status: 'completed' })
    const turn = { schemaVersion: 1, id: 'followup-turn', conversationId, sequence: 2, authorKind: 'user', authorId: 'user_local',
      sourceTurnId: null, requestedAction: 'message', idempotencyKey: 'followup-turn', status: 'pending', finalMessageId: null,
      createdAt: now(), startedAt: null, finishedAt: null }
    mailbox.enqueueInbound({ turn, message: { schemaVersion: 1, id: 'followup-message', conversationId, turnId: turn.id,
      sequence: 2, kind: 'authored', authorKind: 'user', authorId: 'user_local', sourceConversationId: null, sourceTurnId: null,
      idempotencyKey: 'followup-message', contentParts: [{ kind: 'markdown', text: 'Continue the review.' }], createdAt: now() },
    mailbox: { schemaVersion: 1, id: 'followup-mailbox', messageId: 'followup-message', conversationId, targetTurnId: turn.id,
      authorKind: 'user', authorId: 'user_local', enqueueSequence: 2, deliveryState: 'queued', idempotencyKey: 'followup-mailbox',
      createdAt: now(), deliveredAt: null } })
    const claim = mailbox.claimNext({ conversationId, leaseId: 'followup-lease' })
    assert.ok(claim)
    f.events.append(makeAgentEventDraft('agent_run_completed', { finalAuthorityNodeId: 'agent_root', completionReason: 'root_final_emitted',
      run: makeAgentRun({ status: 'completed', delegationPolicy }) }, { attemptId: null }))
    const run = makeAgentRun({ id: 'run_02', rootNodeId: 'root_02', finalAuthorityNodeId: 'root_02', delegationPolicy,
      authorityOwnerRunId: 'run_01', authoritySourceConversationId: conversationId })
    f.events.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high', run,
      rootNode: makeAgentNode({ id: 'root_02', rootNodeId: 'root_02', runId: 'run_02' }) },
    { runId: 'run_02', nodeId: 'root_02', attemptId: null, eventId: 'continued-run', idempotencyKey: 'continued-run' }))
    const node = makeAgentNode({ id: 'followup-a', runId: run.id, rootNodeId: run.rootNodeId, parentNodeId: run.rootNodeId,
      branchPath: [run.rootNodeId, 'followup-a'], taskId: 'branch-a', metadata: { agentDefinition: { reasoningEffort: 'low', limitEffort: 'low' } } })
    const attempt = makeAgentAttempt(node.id, { runId: run.id })
    f.service.queueAttempt({ node, attempt, schedulerEntry: { attemptId: attempt.id, nodeId: node.id, parentNodeId: node.parentNodeId,
      runId: run.id, projectId: run.projectId, threadId: run.threadId, providerId: node.providerId, depth: 1,
      createdAt: now() },
    admissionDrafts: context => f.authority.admissionDrafts({ ...context, admissionKind: 'followup', participantId: conversationId,
      branchTaskId: 'branch-a', conversationClaim: claim, effectiveEffort: 'low' }),
    createOwnership: createManagedContinuationOwnership({ node, attempt, claim, conversationRepository: f.conversations, createdAt: now() }) })
    assert.equal(f.authority.getForRun({ runId: run.id }).consumedExtraAgents, 0)
    assert.equal(participant(f, conversationId).status, 'live')
    assert.equal(f.conversations.getConversationBindingForNode(node.id).conversationId, conversationId)
  } finally { f.db.close() }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRequiredCommand } from '../../src/main/chat/required-command-input.mjs'
import { pipelineRolesWithTemplates, runRequiredCommandBeforeRoot } from '../../src/main/chat/required-command.mjs'
import { getPipelineById } from '../../src/main/moa/pipeline-definitions.mjs'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { createRequire } from 'node:module'

const { normalizeChatTurnOptions: preloadTurnOptions } = createRequire(import.meta.url)('../../src/preload/preload-normalizers.cjs')

test('a required command keeps only a pipeline id with context, or a council question', () => {
  assert.deepEqual(normalizeRequiredCommand({ kind: 'pipeline', pipelineId: ' debug-fix ', context: ' auth ' }), { kind: 'pipeline', pipelineId: 'debug-fix', context: 'auth' })
  assert.deepEqual(normalizeRequiredCommand({ kind: 'council', instruction: 'Which db?' }), { kind: 'council', instruction: 'Which db?' })
  assert.equal(normalizeRequiredCommand({ kind: 'pipeline' }), null)
  assert.equal(normalizeRequiredCommand({ kind: 'shell', command: 'x' }), null)
  // The preload passes the same option on to main.
  for (const value of [{ kind: 'pipeline', pipelineId: 'debug-fix', context: 'auth' }, { kind: 'council', instruction: 'Which db?' }]) {
    assert.deepEqual(preloadTurnOptions({ requiredCommand: value }).requiredCommand, normalizeRequiredCommand(value))
  }
})

test('a workflow step with no saved agent of its name runs on its template, on the chat route', () => {
  const pipeline = getPipelineById('comprehensive-code-review')
  const saved = [{ id: 'r1', name: 'Security Reviewer', providerId: 'anthropic', model: 'm1' }]
  const roles = pipelineRolesWithTemplates(pipeline, saved, { providerId: 'openai', model: 'gpt-x' })
  assert.equal(roles.filter((role) => role.name === 'Security Reviewer').length, 1)
  assert.equal(roles.find((role) => role.name === 'Security Reviewer').id, 'r1')
  const arch = roles.find((role) => role.name === 'Architecture Reviewer')
  assert.equal(arch.providerId, 'openai')
  assert.equal(arch.model, 'gpt-x')
  assert.equal(arch.canWriteFiles, false)
  assert.equal(roles.find((role) => role.name === 'Refactoring Agent').canWriteFiles, true)
  assert.ok(arch.systemPrompt.length > 0)
  assert.ok(roles.some((role) => role.name === 'Refactoring Agent'))
})

test('workflow results reach the root model as one ADDOM notice, recorded for replay', async () => {
  const history = []
  const events = []
  const loop = {}
  let seen = null
  const outcome = await runRequiredCommandBeforeRoot({
    requiredCommand: { kind: 'pipeline', pipelineId: 'comprehensive-code-review', context: 'auth module' },
    history, loop, moaRoles: [], providerId: 'openai', model: 'gpt-x', activeThreadId: 't1', activeTurnId: 'turn1',
    persistTimelineEvent: (kind, payload) => { events.push({ kind, payload }); return { event: { eventId: 7 } } },
    run: { executePipeline: async (pipeline, options) => { seen = options; return { ok: true, steps: [{ roleName: 'Architecture Reviewer', status: 'completed', output: 'Layers ok.' }] } } },
  })
  assert.equal(outcome.handled, true)
  // Its agents are the turn's actions, so the turn is not reported as having run none.
  assert.equal(loop.commandAgentsRan, true)
  assert.equal(seen.initialContext, 'auth module')
  assert.ok(seen.moaRoles.some((role) => role.name === 'Architecture Reviewer'))
  const notice = events.find((event) => event.kind === 'command_result')
  assert.match(notice.payload.content, /Layers ok\./)
  assert.equal(history.length, 1)
  assert.equal(history[0].addomHistory.kind, 'application_notice')
  assert.equal(history[0].addomHistory.sourceEventId, 7)
})

test('a failed workflow ends the turn with the failing step and its reason', async () => {
  await assert.rejects(runRequiredCommandBeforeRoot({
    requiredCommand: { kind: 'pipeline', pipelineId: 'comprehensive-code-review' }, providerId: 'openai', model: 'gpt-x',
    run: { executePipeline: async () => ({ ok: false, steps: [{ roleName: 'Security Reviewer', status: 'failed', envelope: { errors: [{ message: 'provider refused' }] } }] }) },
  }), /step "Security Reviewer": provider refused/)
})

test('a recorded command result replays in place as an ADDOM notice', () => {
  const rows = contextSourcesToHistory([{ kind: 'command_result', content: 'results', turnId: 'turn1', eventId: 9 }])
  const row = rows.find((entry) => entry.content === 'results')
  assert.equal(row.role, 'user')
  assert.equal(row.addomHistory.kind, 'application_notice')
  assert.equal(row.addomHistory.sourceEventId, 9)
})

test('a later turn reads the command result between its request and its answer, once', async () => {
  const { applyPersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
  const history = [
    { role: 'user', content: '/review', addomHistory: { turnId: 'a', sourceEventId: 1 } },
    { role: 'assistant', content: 'Findings', addomHistory: { turnId: 'a', sourceEventId: 3 } },
    { role: 'user', content: 'next', addomHistory: { turnId: 'b' } },
  ]
  const events = [{ eventId: 2, turnId: 'a', kind: 'command_result', role: 'user', content: 'ADDOM ran the workflow', meta: { turnId: 'a' } }]
  const rows = applyPersistedToolHistory(history, events, { activeTurnId: 'b' })
  assert.deepEqual(rows.map((row) => row.content), ['/review', 'ADDOM ran the workflow', 'Findings', 'next'])
  assert.equal(rows[1].addomHistory.kind, 'application_notice')
  const live = [history[0], { role: 'user', content: 'ADDOM ran the workflow', addomHistory: { kind: 'application_notice', turnId: 'a', sourceEventId: 2 } }, ...history.slice(1)]
  assert.equal(applyPersistedToolHistory(live, events, { activeTurnId: 'b' }).filter((row) => row.content === 'ADDOM ran the workflow').length, 1)
})

test('a saved agent made from a step template runs that step, under the step name', () => {
  const pipeline = getPipelineById('comprehensive-code-review')
  const saved = [{ id: 'mine', name: 'Scoped Refactoring Agent', templateId: 'refactoring-agent', providerId: 'anthropic', model: 'm1' }]
  const step = pipelineRolesWithTemplates(pipeline, saved, { providerId: 'openai', model: 'gpt-x' }).filter((role) => role.name === 'Refactoring Agent')
  assert.equal(step.length, 1)
  assert.equal(step[0].id, 'mine')
  assert.equal(step[0].providerId, 'anthropic')
})

test('a failed command keeps its own code, so the reply shows its message', async () => {
  const { normalizeProviderErrorCode } = await import('../../src/common/chat/provider-error-code.mjs')
  assert.equal(normalizeProviderErrorCode('command_failed'), 'command_failed')
})

test('a step\'s staged edits reach the root model as staged, not applied', async () => {
  const history = []
  await runRequiredCommandBeforeRoot({
    requiredCommand: { kind: 'pipeline', pipelineId: 'debug-fix', context: 'x' }, history, providerId: 'openai', model: 'gpt-x',
    run: { executePipeline: async () => ({ ok: true, steps: [{ roleName: 'Refactoring Agent', status: 'completed', output: 'Fixed.',
      envelope: { agents: [{ stagedChanges: [{ revisionId: 'r1', filePath: 'src/a.ts' }] }] } }] }) },
  })
  assert.match(history[0].content, /Staged edits, not applied to the project[^\n]*src\/a\.ts/)
})

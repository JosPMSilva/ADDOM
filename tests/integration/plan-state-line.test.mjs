import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-state-line-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { savePlanDirection, selectPlanAuthoringProfile, writeManagedPlanDocument } =
  await import('../../src/main/chat/plan-runtime-state.mjs')
const { buildPlanStateLine, buildModeToolRefusal, buildModeToolRefusalOutcome } = await import('../../src/main/chat/turn-state-block.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tools.mjs')
const { budgetToolResultForModel } = await import('../../src/main/tools/tool-result-budget.mjs')
const { formatToolResultForDisplay } = await import('../../src/common/chat/tool-result-display.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { executeApprovedToolStep } = await import('../../src/main/chat/chat-stream-tool-execution.mjs')
const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

function createProject(t) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-state-line-project-'))
  t.after(() => fs.rmSync(projectRoot, { recursive: true, force: true }))
  return projectRoot
}

function readyPlan(projectRoot, threadId) {
  const direction = savePlanDirection(projectRoot, { summary: 'Add a CSV export.', expected_revision: 0 }, { threadId })
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, { threadId })
  assert.equal(selected.plan.lifecycle, 'drafting')
  return writeManagedPlanDocument(projectRoot, {
    content: '# Plan\n\nAdd a CSV export.',
    expected_revision: selected.plan.revision,
  }, { threadId })
}

const lastLine = text => String(text).split('\n').at(-1)

test('the state line names mode, lifecycle, revision and the next plan step from disk', (t) => {
  const projectRoot = createProject(t)
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'line', mode: 'plan' }),
    'ADDOM state: Plan mode · no plan yet · next: plan_direction_update')
  const direction = savePlanDirection(projectRoot, { summary: 'Add a CSV export.', expected_revision: 0 }, { threadId: 'line' })
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, { threadId: 'line' })
  const revision = selected.plan.revision
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'line', mode: 'plan' }),
    `ADDOM state: Plan mode · plan draft in progress, not approved for implementation · revision ${revision} · next: plan_document_write with expected_revision ${revision}`)
  const ready = writeManagedPlanDocument(projectRoot, { content: '# Plan\n\nAdd a CSV export.', expected_revision: revision }, { threadId: 'line' })
  // No conversation is involved: the line changes because the stored plan changed.
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'line', mode: 'plan' }),
    `ADDOM state: Plan mode · plan draft under the user's review, not approved for implementation · revision ${ready.plan.revision} · next: wait for the user's review; do not implement`)
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'line', mode: 'execute' }),
    `ADDOM state: Execute mode · plan draft under the user's review, not approved for implementation · revision ${ready.plan.revision} · if the user orders it implemented, call plan_implement first`)
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'line', mode: 'thinking' }),
    `ADDOM state: Thinking mode · plan draft under the user's review, not approved for implementation · revision ${ready.plan.revision}`)
  assert.equal(buildPlanStateLine(projectRoot, { threadId: 'other-thread', mode: 'execute' }), 'ADDOM state: Execute mode · no plan yet')
})

test('every mode refusal carries the state line apart from its text', (t) => {
  const projectRoot = createProject(t)
  const ready = readyPlan(projectRoot, 'refusal')
  const state = `plan draft under the user's review, not approved for implementation · revision ${ready.plan.revision}`
  const refuse = (toolName, mode) => {
    const outcome = buildModeToolRefusalOutcome(projectRoot, { toolName, threadId: 'refusal', mode })
    assert.equal(outcome.result, buildModeToolRefusal(projectRoot, { toolName, threadId: 'refusal', mode }))
    // The text is the refusal alone; the next step is named once, in the state line.
    assert.doesNotMatch(outcome.result, /ADDOM state|Next step/)
    return outcome
  }
  const plan = refuse('run_command', 'plan')
  assert.equal(plan.result, 'Tool error: run_command did not run. Plan mode: project files are read-only, and commands, terminals and agents do not run.')
  assert.equal(plan.stateLine, `ADDOM state: Plan mode · ${state} · next: wait for the user's review; do not implement`)
  const execute = refuse('plan_document_write', 'execute')
  assert.match(execute.result, /runs only in Plan mode/)
  assert.equal(execute.stateLine, `ADDOM state: Execute mode · ${state} · if the user orders it implemented, call plan_implement first`)
  const thinking = refuse('write_file', 'thinking')
  assert.match(thinking.result, /Thinking mode is read-only/)
  assert.equal(thinking.stateLine, `ADDOM state: Thinking mode · ${state}`)
  assert.equal(refuse('git_commit', 'execute').stateLine, `ADDOM state: Execute mode · ${state} · if the user orders it implemented, call plan_implement first`)
})

test('plan tool results and errors carry the state read back after the call', async (t) => {
  const projectRoot = createProject(t)
  const created = await executeTool(projectRoot, 'plan_direction_update', { summary: 'Lock plan contract', expected_revision: 0 },
    { threadId: 'tool-state', mode: 'plan' })
  assert.equal(created.result.plan.revision, 1)
  assert.equal(created.result.addomState, buildPlanStateLine(projectRoot, { threadId: 'tool-state', mode: 'plan' }))
  assert.match(created.result.addomState, /^ADDOM state: Plan mode · plan direction awaiting the user's decision, not approved for implementation · revision 1 · next: /)
  const read = await executeTool(projectRoot, 'plan_read', {}, { threadId: 'tool-state', mode: 'plan' })
  assert.equal(read.result.addomState, created.result.addomState)

  const stale = { summary: 'Another direction', expected_revision: 0 }
  let direct = null
  try { savePlanDirection(projectRoot, stale, { threadId: 'tool-state' }) } catch (error) { direct = error }
  assert.ok(direct, 'a stale revision is refused')
  await assert.rejects(executeTool(projectRoot, 'plan_direction_update', stale, { threadId: 'tool-state', mode: 'plan' }), (error) => {
    assert.equal(error.code, direct.code)
    assert.equal(error.message, direct.message)
    assert.equal(error.addomState, created.result.addomState)
    return true
  })
})

test('the state line survives a head preview and stays out of the result card', (t) => {
  const folder = createProject(t)
  const addomState = 'ADDOM state: Plan mode · plan draft under the user\'s review, not approved for implementation · revision 7 · next: wait for the user\'s review; do not implement'
  const result = { plan: { planId: 'p', revision: 7, document: { content: 'Plan body. '.repeat(40_000) } }, addomState }
  const budgeted = budgetToolResultForModel({ providerId: 'anthropic', model: 'fixture', toolName: 'plan_read', result,
    budgetChars: 4000, threadId: 'thread', turnId: 'turn', projectRoot: folder, userDataPath: folder })
  assert.equal(budgeted.truncationMetadata.truncated, true)
  assert.equal(budgeted.previewDirection, 'head')
  assert.ok(budgeted.resultText.length <= 4000, `${budgeted.resultText.length} chars`)
  assert.ok(budgeted.resultText.endsWith(`\n${addomState}`))
  assert.equal(budgeted.resultText.indexOf('addomState'), -1, 'the line is a trailer, not a JSON field')
  const small = budgetToolResultForModel({ providerId: 'anthropic', model: 'fixture', toolName: 'plan_read',
    result: { plan: { planId: 'p', revision: 7 }, addomState }, threadId: 'thread', turnId: 'turn', projectRoot: folder, userDataPath: folder })
  assert.equal(small.previewDirection, 'none')
  assert.deepEqual(JSON.parse(small.resultText.slice(0, -addomState.length - 1)), { plan: { planId: 'p', revision: 7 } })
  assert.ok(small.resultText.endsWith(`\n${addomState}`))
  assert.doesNotMatch(formatToolResultForDisplay('planning_skill_read', { profile: { id: 'implementation' }, addomState }), /ADDOM state|addomState/)
})

// Records one step the way the round loop does and returns the card text and the model's copy.
function recordStep({ result, stateLine = '', isError = true, toolName = 'plan_direction_update', projectFolder }) {
  const cards = []
  const { resultForModel } = recordToolStepOutcome({
    turnToolResults: [], history: [], send: (channel, payload) => { if (channel === 'chat:tool-result') cards.push(payload) },
    tc: { id: `call_${toolName}`, name: toolName }, toolInput: {}, result, stateLine, isError, decision: 'approved',
    stepId: 'step', threadId: 'thread', turnId: 'turn', projectFolder, providerId: 'anthropic', model: 'fixture',
  })
  assert.equal(cards.length, 1)
  return { card: cards[0].result, resultForModel }
}

test('the card shows the result as before while the model copy ends with the state line', async (t) => {
  const projectRoot = createProject(t)

  // A refusal: the card text is the refusal, the model's copy adds the line.
  const refusal = buildModeToolRefusalOutcome(projectRoot, { toolName: 'write_file', threadId: 'card', mode: 'thinking' })
  const refused = recordStep({ ...refusal, toolName: 'write_file', projectFolder: projectRoot })
  assert.equal(refused.card, refusal.result)
  assert.equal(refused.resultForModel, `${refusal.result}\n${refusal.stateLine}`)

  // A plan result object: the card drops addomState, the model's copy ends with it.
  const created = await executeTool(projectRoot, 'plan_direction_update', { summary: 'Lock plan contract', expected_revision: 0 },
    { threadId: 'card', mode: 'plan' })
  const line = buildPlanStateLine(projectRoot, { threadId: 'card', mode: 'plan' })
  assert.match(line, /plan direction awaiting the user's decision, not approved for implementation · revision 1/)
  const success = recordStep({ result: created.result, isError: false, projectFolder: projectRoot })
  assert.doesNotMatch(success.card, /ADDOM state|addomState/)
  assert.ok(success.resultForModel.endsWith(`\n${line}`))

  // A plan tool error through the main tool step: the error text is unchanged and the line rides apart.
  const stale = { summary: 'Another direction', expected_revision: 0 }
  const step = await executeApprovedToolStep({
    tc: { id: 'call_stale', name: 'plan_direction_update' }, toolInput: stale, mode: 'plan', providerId: 'anthropic', model: 'fixture',
    projectFolder: projectRoot, activeThreadId: 'card', activeTurnId: 'turn', loop: { abortController: new AbortController(), cancelled: false },
    helpers: {
      takeShellWriteSnapshot: async () => null, detectShellWriteArtifactChanges: async () => [],
      executeOpenAILocalRuntimeTool: async () => assert.fail('no local runtime'), isOpenAILocalRuntimeToolName: () => false,
      executeTool,
      resolveToolWriteArtifactMeta: async () => null, buildMissingDependencyInstallHint: () => '', isAbortError: () => false,
    },
  })
  assert.equal(step.isError, true, step.result)
  assert.doesNotMatch(step.result, /ADDOM state/)
  assert.equal(step.stateLine, line)
  const failed = recordStep({ result: step.result, stateLine: step.stateLine, projectFolder: projectRoot })
  assert.equal(failed.card, step.result)
  assert.equal(failed.resultForModel, `${step.result}\n${line}`)

  // The main loop's backstop refusal carries the line the same way.
  const backstop = await executeApprovedToolStep({
    tc: { id: 'call_write', name: 'write_file' }, toolInput: { path: 'a.txt', content: 'x' }, mode: 'plan',
    projectFolder: projectRoot, activeThreadId: 'card', activeTurnId: 'turn', loop: { abortController: new AbortController(), cancelled: false },
    helpers: { executeTool: async () => assert.fail('nothing may run'), isOpenAILocalRuntimeToolName: () => false, isAbortError: () => false },
  })
  assert.equal(backstop.toolExecutionPath, 'pre_execution')
  assert.doesNotMatch(backstop.result, /ADDOM state/)
  assert.equal(backstop.stateLine, line)
})

test('an agent plan tool error keeps its message and gives the model the state line', async (t) => {
  const projectRoot = createProject(t)
  const runtime = { threadId: 'agent-state', turnId: 'turn' }
  const call = input => executeAgentToolCall({ toolCall: { name: 'plan_direction_update', input }, projectFolder: projectRoot, runtime, taskId: 'agent-state' })
  const created = await call({ summary: 'Lock plan contract', expected_revision: 0 })
  assert.equal(created.isToolError, false)
  const failed = await call({ summary: 'Another direction', expected_revision: 0 })
  assert.equal(failed.isToolError, true)
  assert.doesNotMatch(failed.errorMessage, /ADDOM state/)
  assert.equal(failed.result, `Tool error: ${failed.errorMessage}\n${buildPlanStateLine(projectRoot, { threadId: 'agent-state', mode: 'execute' })}`)
  assert.match(lastLine(failed.result), /^ADDOM state: Execute mode · plan direction awaiting the user's decision/)
})

test('plan_read returns the current plan Markdown content without truncating under Anthropic strict mode', async (t) => {
  const projectRoot = createProject(t)
  const opts = { threadId: 'plan-read-content', userDataPath }
  const direction = savePlanDirection(projectRoot, { summary: 'Build harness', expected_revision: 0 }, opts)
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, opts)
  const body = `# Bosun Plan\n\n${'## Milestone section\nExact line to copy for edits.\n\n'.repeat(120)}`
  writeManagedPlanDocument(projectRoot, { content: body, expected_revision: selected.plan.revision }, opts)

  const read = await executeTool(projectRoot, 'plan_read', {}, { threadId: 'plan-read-content', mode: 'plan' })
  assert.equal(read.result.content, `${body.trim()}\n`)
  assert.equal(formatToolResultForDisplay('plan_read', read.result), read.result.summary)

  const budgeted = budgetToolResultForModel({
    providerId: 'anthropic',
    model: 'claude-sonnet-4-6',
    toolName: 'plan_read',
    result: read.result,
    promptBudgetProfile: { id: 'anthropic_strict', family: 'anthropic', perToolOutputPreviewChars: 32_000 },
    threadId: 'plan-read-content',
    turnId: 'turn',
    projectRoot,
    userDataPath,
  })
  assert.equal(budgeted.truncationMetadata.truncated, false)
  assert.match(budgeted.resultText, /Exact line to copy for edits\./)
})

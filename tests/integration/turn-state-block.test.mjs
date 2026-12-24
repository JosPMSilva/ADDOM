import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-state-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { closeDb } = await import('../../src/main/memory/db.mjs')
const {
  addPlanReviewChange,
  answerPlanDirectionQuestion,
  beginPlanReviewRevision,
  implementManagedPlan,
  savePlanDirection,
  selectPlanAuthoringProfile,
  writeManagedPlanDocument,
} = await import('../../src/main/chat/plan-runtime-state.mjs')
const { writeTaskList } = await import('../../src/main/chat/task-list-state.mjs')
const { buildTurnStateBlock, createTurnStateRenderer, TURN_STATE_MARKER, TURN_STATE_END_MARKER } =
  await import('../../src/main/chat/turn-state-block.mjs')
const { appendTurnStateMessage, recordChainTurnState, withRenderedTurnState, __resetChainTurnStatesForTests } =
  await import('../../src/main/api-clients/provider-turn-state.mjs')
const { prepareOpenAIBackgroundTurn } = await import('../../src/main/api-clients/ai-provider.mjs')
const { prepareDispatchRequest } = await import('../../src/main/api-clients/provider-dispatch-preparation.mjs')
const { resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
const { MODE_RULES_PROMPT } = await import('../../src/main/chat/prompt-constants.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { markSummaryRequestRow } = await import('../../src/common/chat/turn-user-message.mjs')
const { findAnthropicTurnOpenerIndex } = await import('../../src/main/api-clients/anthropic-prompt-cache.mjs')
const { isOpenAINewUserTurn } = await import('../../src/main/api-clients/openai-turn-instructions.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

function createProject(t) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-state-project-'))
  t.after(() => fs.rmSync(projectRoot, { recursive: true, force: true }))
  return projectRoot
}

const render = (projectRoot, threadId, extra = {}) =>
  buildTurnStateBlock(projectRoot, { threadId, mode: 'plan', userDataPath, ...extra })

function draftingPlan(projectRoot, threadId) {
  const direction = savePlanDirection(projectRoot, { summary: 'Add a CSV export.', expected_revision: 0 }, { threadId, userDataPath })
  return selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, { threadId, userDataPath })
}

function readyPlan(projectRoot, threadId) {
  const selected = draftingPlan(projectRoot, threadId)
  return writeManagedPlanDocument(projectRoot, {
    content: '# Plan\n\n## Reliability\n\nPreserve this paragraph.',
    expected_revision: selected.plan.revision,
  }, { threadId, userDataPath })
}

test('execute and thinking modes render the mode alone', () => {
  const execute = buildTurnStateBlock('', { mode: 'execute' })
  assert.ok(execute.startsWith(TURN_STATE_MARKER))
  assert.ok(execute.endsWith(TURN_STATE_END_MARKER))
  assert.match(execute, /Mode: execute\./)
  assert.doesNotMatch(execute, /Allowed tools|Plan:/)
  const thinking = buildTurnStateBlock('', { mode: 'thinking' })
  assert.match(thinking, /Mode: thinking\.\nAllowed tools: file read, web fetch and image view tools/)
  assert.doesNotMatch(thinking, /plan_document_write/)
})

test('outside plan mode the block names a live plan document, and drops it once the plan is done or deleted', (t) => {
  const projectRoot = createProject(t)
  const threadId = 'plan-outside'
  const execute = () => buildTurnStateBlock(projectRoot, { threadId, mode: 'execute', userDataPath })
  assert.doesNotMatch(execute(), /Plan document:/)
  const ready = readyPlan(projectRoot, threadId)
  const filePath = ready.plan.document.filePath
  assert.ok(execute().includes(`Plan document: ${filePath} · revision ${ready.plan.revision} · draft under the user's review`))
  assert.match(buildTurnStateBlock(projectRoot, { threadId, mode: 'thinking', userDataPath }), /Read it before answering a question about the plan\./)
  implementManagedPlan(projectRoot, { expected_revision: ready.plan.revision }, { threadId, userDataPath })
  // Approved, before Execute writes its list: the plan is live.
  assert.match(execute(), /Plan document: .* approved by the user/)
  writeTaskList(projectRoot, { tasks: [{ content: 'Keep the reliability paragraph.', status: 'in_progress' }] }, { threadId, userDataPath })
  assert.match(execute(), /Plan document: .* approved by the user/)
  // Every step of Execute's list done: the plan has ended and the line goes.
  writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }] }, { threadId, userDataPath })
  assert.doesNotMatch(execute(), /Plan document:/)

  const other = readyPlan(projectRoot, 'plan-deleted')
  fs.rmSync(other.plan.document.filePath)
  assert.doesNotMatch(buildTurnStateBlock(projectRoot, { threadId: 'plan-deleted', mode: 'execute', userDataPath }), /Plan document:/)
})

test('plan mode with no plan names the first step', (t) => {
  const block = render(createProject(t), 'no-plan')
  assert.match(block, /Mode: plan\.\nAllowed tools: .*plan_document_write/)
  assert.match(block, /Plan: none yet\./)
  assert.match(block, /Next step: Inspect the repository evidence, then call plan_direction_update/)
})

test('awaiting a decision renders the direction, its answers and the stage step', (t) => {
  const projectRoot = createProject(t)
  const threadId = 'awaiting'
  const direction = savePlanDirection(projectRoot, {
    summary: 'Build a report.',
    questions: [{ id: 'format', question: 'Which format?' }, { id: 'scope', question: 'Which scope?' }],
  }, { threadId, userDataPath, expectedRevision: 0 })
  const collecting = render(projectRoot, threadId)
  assert.match(collecting, /lifecycle awaiting_decision · direction stage collecting_answers/)
  assert.match(collecting, /Build a report\./)
  assert.match(collecting, /Next step: Wait for the user's answers in the Direction Card/)

  const first = answerPlanDirectionQuestion(projectRoot, {
    question_id: 'format', answer: { kind: 'custom', text: 'Markdown' },
    expected_revision: direction.plan.revision, expected_direction_revision: direction.plan.direction.revision,
  }, { threadId, userDataPath })
  const answered = answerPlanDirectionQuestion(projectRoot, {
    question_id: 'scope', answer: { kind: 'custom', text: 'Only the API' },
    expected_revision: first.plan.revision, expected_direction_revision: first.plan.direction.revision,
  }, { threadId, userDataPath })
  assert.equal(answered.plan.direction.stage, 'synthesizing')
  const waiting = render(projectRoot, threadId)
  assert.match(waiting, /Which format\?: Markdown/)
  assert.match(waiting, /Only the API/)
  assert.match(waiting, /Next step: ADDOM runs the direction synthesis/)

  const planAction = { ...answered.action, kind: 'synthesize_direction', planId: answered.plan.planId,
    expectedRevision: answered.plan.revision, expectedDirectionRevision: answered.plan.direction.revision,
    expectedAnswerRevision: answered.plan.direction.answerRevision }
  const running = render(projectRoot, threadId, { planAction, strict: true })
  assert.match(running, /Running lifecycle action:\n/)
  assert.match(running, /Next step: Call plan_direction_finalize once/)
})

test('drafting renders the selected profile and the current revision', (t) => {
  const projectRoot = createProject(t)
  const selected = draftingPlan(projectRoot, 'drafting')
  const block = render(projectRoot, 'drafting')
  assert.match(block, new RegExp(`revision ${selected.plan.revision} · lifecycle drafting`))
  assert.match(block, /\[ADDOM Selected Plan Authoring Profile\]/)
  assert.match(block, new RegExp(`Write the complete managed plan with the selected profile, then call plan_document_write with expected_revision ${selected.plan.revision}\\.`))
})

test('revising renders every pending review change with its anchor', (t) => {
  const projectRoot = createProject(t)
  const threadId = 'revising'
  const ready = readyPlan(projectRoot, threadId)
  assert.match(render(projectRoot, threadId), /lifecycle ready_for_review[\s\S]*Do not implement it\./)
  let revision = ready.plan.revision
  for (const instruction of ['Explain the failure boundary.', 'Add verification evidence.', 'Name the owner.']) {
    revision = addPlanReviewChange(projectRoot, {
      expected_revision: revision, heading_anchor: 'Reliability', block_id: 'paragraph-1', block_kind: 'paragraph',
      block_text: 'Preserve this paragraph.', instruction,
    }, { threadId, userDataPath }).plan.revision
  }
  const submitted = beginPlanReviewRevision(projectRoot, { expected_revision: revision }, { threadId, userDataPath })
  const block = render(projectRoot, threadId)
  assert.match(block, /lifecycle revising/)
  assert.match(block, /\[ADDOM Selected Plan Authoring Profile\]/)
  assert.match(block, /Pending review changes:\n1\. Instruction: Explain the failure boundary\.\n {3}Target block: paragraph \(paragraph-1\)\n {3}Section: Reliability\n {3}Block text: Preserve this paragraph\./)
  assert.match(block, /2\. Instruction: Add verification evidence\./)
  assert.match(block, /3\. Instruction: Name the owner\./)
  assert.match(block, new RegExp(`Apply every pending review change, steps included, in one plan_document_write call with exact edits and expected_revision ${submitted.plan.revision}\\.`))

  const withAction = render(projectRoot, threadId, { planAction: submitted.action, strict: true })
  assert.match(withAction, /Running lifecycle action:\n/)
  assert.match(withAction, /including ones that add, remove, move or reword implementation steps, in exactly one plan_document_write call/)
  for (const instruction of ['Explain the failure boundary.', 'Add verification evidence.', 'Name the owner.']) {
    assert.ok(withAction.includes(instruction), instruction)
  }
  assert.ok(withAction.includes('Preserve this paragraph.'), 'the revise action carries the current document')
})

test('an approved plan waits for the user to switch to execute', (t) => {
  const projectRoot = createProject(t)
  const ready = readyPlan(projectRoot, 'approved')
  implementManagedPlan(projectRoot, { expected_revision: ready.plan.revision }, { threadId: 'approved', userDataPath })
  assert.match(render(projectRoot, 'approved'), /lifecycle approved[\s\S]*Next step: The plan is approved\. Implementation starts only when the user switches to execute mode\./)
})

test('the renderer reads the plan store again for each request and drops a completed action', (t) => {
  const projectRoot = createProject(t)
  const threadId = 'fresh-render'
  const selected = draftingPlan(projectRoot, threadId)
  const staleAction = { kind: 'revise_plan', planId: selected.plan.planId, expectedRevision: 0, requestId: 'old' }
  assert.throws(() => render(projectRoot, threadId, { planAction: staleAction, strict: true }))
  const renderTurnState = createTurnStateRenderer(projectRoot, { threadId, mode: 'plan', planAction: staleAction })
  const beforeWrite = withRenderedTurnState({ renderTurnState, requestContext: { threadId } }).requestContext
  assert.equal(beforeWrite.threadId, threadId)
  assert.match(beforeWrite.turnState, /lifecycle drafting/)
  assert.doesNotMatch(beforeWrite.turnState, /Running lifecycle action/)
  assert.match(renderTurnState(), /lifecycle drafting/)
  writeManagedPlanDocument(projectRoot, { content: '# Plan', expected_revision: selected.plan.revision },
    { threadId, userDataPath })
  assert.match(renderTurnState(), /lifecycle ready_for_review/)
})

test('the block goes after every prepared row and stays out of the history it came from', () => {
  const turnState = `${TURN_STATE_MARKER}\nMode: plan.\n${TURN_STATE_END_MARKER}`
  const history = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Plan the export.' }]
  for (const [providerId, model, role] of [['deepseek', 'deepseek-v4-pro', 'user'], ['anthropic', 'claude-haiku-5-5', 'user'],
    ['openai', 'gpt-5.4', 'developer']]) {
    const prepared = prepareDispatchRequest({ providerId, model, messages: history, requestContext: { turnState } }, resolveProviderAdapter)
    assert.ok(prepared, providerId)
    const last = prepared.messages.at(-1)
    assert.equal(last.role, role, providerId)
    assert.equal(JSON.stringify(last.content).includes('Mode: plan.'), true, providerId)
    assert.equal(prepared.messages.filter(row => JSON.stringify(row.content).includes(TURN_STATE_MARKER)).length, 1, providerId)
  }
  assert.equal(history.length, 2)
  assert.deepEqual(appendTurnStateMessage(history, '', 'openai'), history)
})

test('Mistral gets the block inside the last tool result or user row, never a user row after a tool', () => {
  const turnState = `${TURN_STATE_MARKER}
Mode: plan.
${TURN_STATE_END_MARKER}`
  const toolRound = [{ role: 'user', content: 'Plan the export.' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call1', toolName: 'read_file', input: { path: 'a.md' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call1', toolName: 'read_file', output: { type: 'json', value: { text: 'notes' } } }] }]
  const prepared = prepareDispatchRequest({ providerId: 'mistral', model: 'mistral-large-latest', messages: toolRound,
    requestContext: { turnState } }, resolveProviderAdapter)
  assert.deepEqual(prepared.messages.map(row => row.role), ['user', 'assistant', 'tool'])
  const output = prepared.messages.at(-1).content.at(-1).output
  assert.equal(output.type, 'text')
  assert.ok(output.value.startsWith('{"text":"notes"}') && output.value.endsWith(turnState))
  assert.equal(toolRound[2].content[0].output.type, 'json')

  const opener = appendTurnStateMessage([{ role: 'user', content: 'Plan the export.' }], turnState, 'mistral')
  assert.equal(opener.length, 1)
  assert.deepEqual(opener[0].content, [{ type: 'text', text: 'Plan the export.' }, { type: 'text', text: turnState }])
})

test('routes other than OpenAI and Anthropic never get two user rows in a row', () => {
  const turnState = `${TURN_STATE_MARKER}\nMode: plan.\n${TURN_STATE_END_MARKER}`
  const history = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Plan the export.' }]
  for (const [providerId, model] of [['deepseek', 'deepseek-v4-pro'], ['gemini', 'gemini-2.5-flash'], ['ollama', 'qwen3:8b']]) {
    const prepared = prepareDispatchRequest({ providerId, model, messages: history, requestContext: { turnState } }, resolveProviderAdapter)
    assert.ok(prepared, providerId)
    assert.equal(prepared.messages.filter(row => row.role === 'user').length, 1, providerId)
    assert.equal(prepared.messages.at(-1).content.at(-1).text, turnState, providerId)
  }
  const anthropic = appendTurnStateMessage(history, turnState, 'anthropic')
  assert.deepEqual(anthropic.slice(0, 2), history)
  assert.equal(anthropic.length, 3)
  // A tool round ends with the tool row; outside Mistral the block follows it as its own row.
  const toolRow = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c', toolName: 'read_file', output: { type: 'text', value: 'x' } }] }
  assert.deepEqual(appendTurnStateMessage([toolRow], turnState, 'deepseek').at(-1), { role: 'user', content: [{ type: 'text', text: turnState }] })
  // Mistral's SDK sends a multi-part output as its JSON text, so the merged text matches what it would have sent.
  const parts = [{ type: 'text', text: 'shot' }, { type: 'image-data', data: 'AAAA', mediaType: 'image/png' }]
  const merged = appendTurnStateMessage([{ ...toolRow, content: [{ ...toolRow.content[0], output: { type: 'content', value: parts } }] }],
    turnState, 'mistral').at(-1).content[0].output
  assert.deepEqual(merged, { type: 'text', value: `${JSON.stringify(parts)}\n\n${turnState}` })
})

test('prefix-cached routes keep the system row the same across turns and send the turn context with the opener', () => {
  const turnState = `${TURN_STATE_MARKER}\nMode: plan.\n${TURN_STATE_END_MARKER}`
  const system = (cycles, brief) => ({ role: 'system', content: ['You are ADDOM.',
    `[ADDOM Runtime Context]\nos_family=windows\nterminal_tool_cycles=${cycles}`,
    `[ADDOM EXECUTION BRIEF]\n${brief}\n[ADDOM EXECUTION BRIEF END]`].join('\n\n') })
  const turn1 = [system(2, 'Brief A'), { role: 'user', content: 'Read app.js.' }]
  const turn2 = [system(5, 'Brief B'), { role: 'user', content: 'Read app.js.' }, { role: 'assistant', content: 'Read.' },
    { role: 'user', content: 'Plan the filter.' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'a.md' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'x' } }] }]
  for (const [providerId, model] of [['deepseek', 'deepseek-v4-pro'], ['gemini', 'gemini-2.5-flash'], ['ollama', 'qwen3:8b']]) {
    const [first, second] = [turn1, turn2].map(messages =>
      prepareDispatchRequest({ providerId, model, messages, requestContext: { turnState } }, resolveProviderAdapter).messages)
    assert.deepEqual(second[0], first[0], providerId)
    assert.equal(JSON.stringify(first[0]).includes('terminal_tool_cycles'), false, providerId)
    assert.match(JSON.stringify(first[0]), /os_family=windows/, providerId)
    const opener = second.findLast(row => row.role === 'user' && JSON.stringify(row.content).includes('Plan the filter.'))
    assert.match(JSON.stringify(opener.content), /terminal_tool_cycles=5[\s\S]*Brief B/, providerId)
    assert.equal(JSON.stringify(second).includes('Brief A'), false, providerId)
    assert.equal(JSON.stringify(second.at(-1).content).includes(TURN_STATE_MARKER), true, providerId)
  }
  // OpenAI and Anthropic split it in their own adapters.
  assert.deepEqual(appendTurnStateMessage(turn1, '', 'anthropic'), turn1)
  assert.deepEqual(appendTurnStateMessage(turn1, '', 'openai'), turn1)
})

test('a later turn resends the previous turn byte for byte, its opener with the context it was sent with', async () => {
  const { applyTurnOpeners } = await import('../../src/main/chat/turn-opener-history.mjs')
  const withoutCacheMarks = rows => JSON.parse(JSON.stringify(rows, (key, value) => (key === 'providerOptions' ? undefined : value)))
  const call = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'app.js' } }] }
  const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'x' } }] }
  for (const [providerId, model] of [['deepseek', 'deepseek-v4-pro'], ['gemini', 'gemini-2.5-flash'], ['ollama', 'qwen3:8b'],
    ['anthropic', 'claude-sonnet-4-5']]) {
    const snapshots = []
    const turn = (turnId, userMessage, sourceHistoryMessages) => buildChatStreamRoundContext({
      providerId, model, mode: 'execute', permissionMode: 'ask', settings: {}, userMessage, sourceHistoryMessages,
      activeThreadId: `opener-${providerId}`, effectiveProjectFolder: process.cwd(), activeTurnId: turnId,
      resolvedToolSurface: { toolSurfaceKind: 'local_tools', delegationBackend: 'none' }, loop: { abortController: new AbortController() },
      persistTimelineEvent: (kind, event) => { if (kind === 'turn_context_snapshot') snapshots.push(event.meta.turnOpener) },
    })
    const wire = messages => withoutCacheMarks(prepareDispatchRequest({ providerId, model, messages, requestContext: {} }, resolveProviderAdapter).messages)
    const opener = (turnId, content) => ({ role: 'user', content, addomHistory: { turnId } })
    const first = await turn('one', 'Read app.js.', [opener('one', 'Read app.js.')])
    const lastRound = wire([...first.history, call, result])
    // The stored history, as the thread replays it for the next turn.
    const stored = [opener('one', 'Read app.js.'), call, result, { role: 'assistant', content: 'Read.' }, opener('two', 'Plan the filter.')]
    const second = await turn('two', 'Plan the filter.', applyTurnOpeners(stored, snapshots))
    const next = wire(second.history)
    assert.deepEqual(next.slice(0, lastRound.length), lastRound, providerId)
    assert.match(JSON.stringify(lastRound.find(row => row.role === 'user').content), /CURRENT TURN CONTEXT/, providerId)
  }
})

test('a summary request keeps the turn context on the chat opener, so it shares the chat prefix', () => {
  const system = { role: 'system', content: 'You are ADDOM.\n\n[ADDOM EXECUTION BRIEF]\nBrief B\n[ADDOM EXECUTION BRIEF END]' }
  const chat = [system, { role: 'user', content: 'Plan the filter.' }, { role: 'assistant', content: 'Planned.' }]
  const prompt = markSummaryRequestRow({ role: 'user', content: 'Summarize the conversation above.' })
  for (const [providerId, model] of [['deepseek', 'deepseek-v4-pro'], ['gemini', 'gemini-2.5-flash'], ['ollama', 'qwen3:8b']]) {
    const [sent, summary] = [chat, [...chat, prompt]].map(messages =>
      prepareDispatchRequest({ providerId, model, messages, requestContext: {} }, resolveProviderAdapter).messages)
    assert.deepEqual(summary.slice(0, sent.length), sent, providerId)
    assert.match(JSON.stringify(sent[1].content), /Brief B/, providerId)
    assert.equal(JSON.stringify(summary.at(-1).content).includes('Brief B'), false, providerId)
  }
  // Anthropic and OpenAI find the opener with the same rule.
  assert.equal(findAnthropicTurnOpenerIndex([...chat, prompt]), 1)
  assert.equal(isOpenAINewUserTurn(prompt, chat.at(-1)), false)
})

test('an OpenAI response chain is sent the block again only when it changed or was compacted', () => {
  __resetChainTurnStatesForTests()
  const drafting = `${TURN_STATE_MARKER}
Mode: plan.
Next step: draft.
${TURN_STATE_END_MARKER}`
  const review = `${TURN_STATE_MARKER}
Mode: plan.
Next step: review.
${TURN_STATE_END_MARKER}`
  const rows = [{ role: 'tool', content: [] }]
  const sent = (turnState, openAIContext) => appendTurnStateMessage(rows, turnState, 'openai', openAIContext).length > rows.length
  assert.equal(sent(drafting, null), true)
  assert.equal(sent(drafting, { previousResponseId: 'resp_1' }), true)
  recordChainTurnState(drafting, { responseId: 'resp_1' })
  recordChainTurnState(drafting, { responseId: 'resp_2' })
  assert.equal(sent(drafting, { previousResponseId: 'resp_2' }), false)
  assert.equal(sent(drafting, null), true, 'a fresh chain always gets the block')
  assert.equal(sent(review, { previousResponseId: 'resp_2' }), true)
  recordChainTurnState(drafting, { responseId: 'resp_3', autoCompactionApplied: true })
  assert.equal(sent(drafting, { previousResponseId: 'resp_3' }), true)
  // Other providers resend it on every round.
  assert.equal(appendTurnStateMessage(rows, drafting, 'deepseek', { previousResponseId: 'resp_2' }).length, 2)
  __resetChainTurnStatesForTests()
})

test('an OpenAI background turn carries the block rendered for it', async () => {
  const turnState = `${TURN_STATE_MARKER}
Mode: thinking.
${TURN_STATE_END_MARKER}`
  const turn = await prepareOpenAIBackgroundTurn('openai', 'sk-test', [{ role: 'user', content: 'Explain the export.' }], {
    model: 'gpt-5.4', renderTurnState: () => turnState, requestContext: { threadId: '' },
    providerRuntimeSettings: { enableBackgroundMode: true },
  })
  assert.deepEqual(turn.messages.at(-1), { role: 'developer', content: turnState })
  assert.equal(turn.requestContext.turnState, turnState)
})

test('the system prompt holds every mode and stays the same across modes', async () => {
  const systemPrompts = {}
  // The full fixed list, so the execution rules in the system row list write and shell tools in every mode.
  const tools = toAISDKTools('ask', true, { terminalSessionRuntimeHealth: { status: 'supported' } })
  const projectFolder = fs.mkdtempSync(path.join(userDataPath, 'same-prompt-'))
  const opened = registerProject(projectFolder)
  for (const mode of ['execute', 'plan', 'thinking']) {
    const round = await buildChatStreamRoundContext({
      providerId: 'deepseek', model: 'deepseek-v4-pro', mode, permissionMode: 'ask', settings: {}, tools,
      activeProjectId: opened.project.id, activeThreadId: opened.activeThread.id,
      effectiveProjectFolder: projectFolder, activeTurnId: `turn-${mode}`,
      sourceHistoryMessages: [{ role: 'user', content: 'Plan the export.' }],
      resolvedToolSurface: { toolSurfaceKind: 'local_tools', delegationBackend: 'none' },
      loop: { abortController: new AbortController() },
    })
    assert.equal(round.ok, true, mode)
    assert.equal(typeof round.options.renderTurnState, 'function', mode)
    assert.match(round.options.renderTurnState(), new RegExp(`Mode: ${mode}\\.`))
    const system = String(round.history[0].content)
    assert.ok(system.includes(MODE_RULES_PROMPT), mode)
    assert.equal(JSON.stringify(round.history).includes(TURN_STATE_END_MARKER), false, mode)
    assert.match(system, /\[ADDOM EXECUTION RULES\][\s\S]*Enabled tools: [^\n]*write_file/, mode)
    // Compared whole, execution rules included: only the Turn State carries the mode.
    systemPrompts[mode] = system
  }
  assert.equal(systemPrompts.plan, systemPrompts.execute)
  assert.equal(systemPrompts.thinking, systemPrompts.execute)
})

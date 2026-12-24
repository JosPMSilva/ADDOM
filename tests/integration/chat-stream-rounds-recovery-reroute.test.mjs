import test from 'node:test'
import assert from 'node:assert/strict'
import { buildToolResultMessage, buildAssistantToolUseMessage as buildToolUse } from '../../src/main/api-clients/ai-provider.mjs'

import { runToolCallBatchForRound } from '../../src/main/chat/chat-stream-rounds.mjs'
import { runProviderModelRound } from '../../src/main/chat/chat-stream-model-round.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { prepareOpenAIContinuationMessages } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'

function buildTools(names = []) {
  return Object.fromEntries(
    names.map((name) => [name, { description: `${name} tool`, inputSchema: {} }]),
  )
}

function createBaseArgs(overrides = {}) {
  const history = overrides.history || []
  const turnToolResults = overrides.turnToolResults || []
  const loop = overrides.loop || { cancelled: false, abortController: new AbortController() }
  return {
    toolCalls: overrides.toolCalls || [],
    loop,
    sender: null,
    wid: 0,
    settings: {},
    projectFolder: process.cwd(),
    providerId: 'openai',
    model: 'gpt-test',
    activeThreadId: 'thread_recovery_reroute',
    activeTurnId: 'turn_recovery_reroute',
    history,
    turnToolResults,
    activeToolDefinitions: overrides.activeToolDefinitions || {},
    tools: overrides.tools || {},
    toolExecutionMap: overrides.toolExecutionMap || {},
    errorDiagnostics: overrides.errorDiagnostics || {
      approvalPromptCount: 0,
      riskyApprovalPromptCount: 0,
      approvalAutoSources: {},
      approvalApprovedCount: 0,
      approvalDeniedCount: 0,
      approvalPolicyBlockedCount: 0,
      approvalUserDeniedCount: 0,
      approvalTimeoutCount: 0,
    },
    send: overrides.send || (() => {}),
    persistTimelineEvent: overrides.persistTimelineEvent || (() => {}),
    sendTurnState: () => {},
    emitTurnRuntimeDiagnostics: () => {},
    requestFanoutConfirmation: async () => null,
    consecutiveErrorRounds: overrides.consecutiveErrorRounds || 0,
    helpers: {
      toToolEventInput: (_toolName, input) => input,
      shouldBlockEditFileWithoutInspection: () => ({ blocked: false, message: '' }),
      recordToolStepOutcome: (payload) => {
        const normalizedResult = String(payload.result || '')
        const derivedFailureClass = payload.lintResult?.failureClass
          || (/old_text not found/i.test(normalizedResult) ? 'EXACT_TEXT_NO_MATCH' : '')
        turnToolResults.push({
          toolName: payload.tc?.name,
          input: payload.toolInput,
          decision: payload.decision,
          isError: payload.isError,
          result: payload.result,
          lintCode: payload.lintResult?.lintCode || '',
          rerouteToolName: payload.lintResult?.rerouteToolName || '',
          failureClass: derivedFailureClass,
        })
      },
      buildToolResultMessage,
      trimText: (value) => String(value ?? ''),
      extractRunCommandMeta: () => ({}),
      runDelegationToolCall: async () => ({ handled: false }),
      resolveToolApprovalForStep: async () => ({ decision: 'approved', denyReason: '' }),
      bumpRuntimeCount: () => {},
      takeShellWriteSnapshot: async () => null,
      detectShellWriteArtifactChanges: async () => [],
      executeOpenAILocalRuntimeTool: async () => null,
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: overrides.executeTool || (async () => ({ result: 'unexpected execution' })),
      resolveToolWriteArtifactMeta: async () => null,
      getBaseRevisionId: () => '',
      buildMissingDependencyInstallHint: () => '',
      isAbortError: () => false,
      extractPrefixedMetaFromResultText: () => '',
      recordInspectedPathForTurn: () => {},
      ...(overrides.helpers || {}),
    },
  }
}

test('an all-failed tool round adds only stored rows, so the next turn keeps a byte-identical request prefix', async () => {
  const stored = []
  const persistTimelineEvent = (kind, options) => {
    stored.push({ kind, options })
    return { event: { eventId: 100 + stored.length } }
  }
  const opening = [
    { role: 'system', content: 'Stable project instructions.' },
    { role: 'user', content: 'Read missing.txt.' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call_missing', toolName: 'read_file', input: { path: 'missing.txt' } }] },
  ]
  const history = [...opening]
  const args = createBaseArgs({
    history,
    persistTimelineEvent,
    toolCalls: [{ id: 'call_missing', name: 'read_file', input: { path: 'missing.txt' } }],
    activeToolDefinitions: buildTools(['read_file']),
    executeTool: async () => { throw new Error('File not found: missing.txt') },
    helpers: { recordToolStepOutcome },
  })
  const outcome = await runToolCallBatchForRound(args)
  assert.equal(outcome.consecutiveErrorRounds, 1, 'the round counts as all failed')

  const added = history.slice(opening.length)
  assert.equal(added.length, 1)
  assert.equal(added[0].role, 'tool')
  const storedIds = new Set(stored.map((_, index) => 101 + index))
  assert.ok(added.every(row => storedIds.has(row.addomHistory?.sourceEventId)), 'every row the round added has a stored event')

  // The next turn rebuilds from stored rows only; a row that lived only in memory would be missing there.
  const nextTurnHistory = [...opening, ...added.filter(row => storedIds.has(row.addomHistory?.sourceEventId)),
    { role: 'user', content: 'Next.' }]
  const inTurn = prepareOpenAIContinuationMessages(history).messages
  const nextTurn = prepareOpenAIContinuationMessages(nextTurnHistory).messages
  assert.equal(JSON.stringify(nextTurn.slice(0, inTurn.length)), JSON.stringify(inTurn))
})

test('a save in the hosted image response is held and receives the new attachment id', async () => {
  let executed = 0
  const args = createBaseArgs({ toolCalls: [{ id: 'save', name: 'save_attachment', input: { attachment_id: 'old-logo', path: 'hero.png' } }],
    activeToolDefinitions: buildTools(['save_attachment']), executeTool: async () => { executed++; return { result: 'saved' } } })
  args.hostedImageGenerated = true
  args.generatedArtifacts = [{ kind: 'image', attachmentId: 'new-hero', prompt: 'Wide hero', fileName: 'hero.png' }]
  await runToolCallBatchForRound(args)
  assert.equal(executed, 0)
  assert.equal(args.turnToolResults.length, 1)
  assert.equal(args.turnToolResults[0].isError, false)
  assert.match(args.turnToolResults[0].result, /new-hero/)
  assert.match(args.turnToolResults[0].result, /call save_attachment again/i)
  args.hostedImageGenerated = false
  args.generatedArtifacts = []
  args.toolCalls = [{ id: 'save-next', name: 'save_attachment', input: { attachment_id: 'new-hero', path: 'hero.png' } }]
  await runToolCallBatchForRound(args)
  assert.equal(executed, 1, 'the explicit next response may save the new image')
})

test('a later round keeps the turn image for the answer but gives the save guard only its own outputs', async () => {
  const image = { attachmentId: 'new-hero', previewUrl: 'addom-attachment://attachment/new-hero', prompt: 'Wide hero', fileName: 'hero.png' }
  const loop = { cancelled: false, turnGeneratedArtifacts: [image] }
  const round = await runProviderModelRound({ providerId: 'openai', model: 'fixture', round: 2, loop,
    history: [{ role: 'user', content: 'Save the hero.' }], tools: { save_attachment: {} },
    activeThreadId: 'thread', activeTurnId: 'turn', activeAssistantMessageId: 'reply',
    rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    errorDiagnostics: { mode: 'execute', requestedToolCount: 1, usedTools: [], toolCallCount: 0, guardrailFailures: [] },
    assistantFinalPhase: 'final_answer', assistantCommentaryPhase: 'commentary', buildAssistantToolUseMessage: buildToolUse,
    createStreamWithTools: async () => ({ text: '', stopReason: 'tool_calls', reasoning: '', usage: null,
      toolCalls: [{ id: 'save', name: 'save_attachment', input: { attachment_id: 'new-hero', path: 'hero.png' } }] }) })
  assert.deepEqual(round.roundGeneratedArtifacts, [])
  assert.equal(round.hostedImageGenerated, false)
  assert.equal(loop.turnGeneratedArtifacts.length, 1)
  let executed = 0
  const args = createBaseArgs({ toolCalls: round.toolCalls, activeToolDefinitions: buildTools(['save_attachment']),
    executeTool: async () => { executed++; return { result: 'saved' } } })
  args.generatedArtifacts = round.roundGeneratedArtifacts
  args.hostedImageGenerated = round.hostedImageGenerated
  await runToolCallBatchForRound(args)
  assert.equal(executed, 1)
})

test('an uncached hosted image still prevents saving an older attachment', async () => {
  let executed = 0
  const args = createBaseArgs({ toolCalls: [{ id: 'save', name: 'save_attachment', input: { attachment_id: 'old-logo', path: 'hero.png' } }],
    activeToolDefinitions: buildTools(['save_attachment']), executeTool: async () => { executed++; return { result: 'saved' } } })
  args.hostedImageGenerated = true
  await runToolCallBatchForRound(args)
  assert.equal(executed, 0)
  assert.match(args.turnToolResults[0].result, /No new attachment_id/)
})

test('runToolCallBatchForRound records malformed provider arguments without approval or execution', async () => {
  let recorded = null
  let approvalCalls = 0
  let executeCalls = 0
  const args = createBaseArgs({
    toolCalls: [{
      id: 'call_invalid_arguments',
      name: 'write_file',
      input: '{"path":',
      invalid: true,
    }],
    helpers: {
      recordToolStepOutcome: (payload) => {
        recorded = payload
      },
      resolveToolApprovalForStep: async () => {
        approvalCalls += 1
        return { decision: 'approved', denyReason: '' }
      },
      executeTool: async () => {
        executeCalls += 1
        return { result: 'unexpected execution' }
      },
    },
  })

  await runToolCallBatchForRound(args)

  assert.equal(approvalCalls, 0)
  assert.equal(executeCalls, 0)
  assert.match(recorded?.result || '', /malformed tool arguments/i)
  assert.equal(recorded?.toolInput, '{"path":')
  assert.equal(recorded?.toolEventInput.rawArguments, '{"path":')
  assert.equal(recorded?.toolExecutionPath, 'provider_adapter')
})

test('a valid historical write call unavailable in Thinking keeps its arguments and explains the mode ceiling', async () => {
  let recorded = null
  const events = []
  let executionCalls = 0
  let modelText = ''
  const input = { path: 'src/example.js', content: 'export const example = true' }
  const args = createBaseArgs({
    persistTimelineEvent: (type, event) => events.push({ type, ...event }),
    toolCalls: [{ id: 'mode_filtered', name: 'write_file', input, invalid: true,
      error: { name: 'AI_NoSuchToolError', message: 'Tool write_file is not available' } }],
    helpers: {
      recordToolStepOutcome: (payload) => { recorded = payload; modelText = recordToolStepOutcome(payload).resultForModel },
      resolveToolApprovalForStep: async () => { executionCalls += 1 },
      executeTool: async () => { executionCalls += 1 },
    },
  })
  args.mode = 'thinking'
  await runToolCallBatchForRound(args)
  assert.equal(executionCalls, 0)
  // The model's copy ends with the plan state line; the card keeps the plain refusal text.
  assert.match(modelText, /^Tool error: write_file did not run\. Thinking mode is read-only: .*ask the user to switch to Execute\.\nADDOM state: Thinking mode · [^\n]+$/)
  assert.match(recorded.result, /^Tool error: write_file did not run\. Thinking mode is read-only: .*ask the user to switch to Execute\.$/)
  assert.equal(events.find((entry) => entry.type === 'tool_result')?.content, recorded.result)
  assert.doesNotMatch(recorded.result, /malformed/)
  assert.deepEqual(recorded.toolInput, input)
  assert.deepEqual(recorded.toolEventInput.rawArguments, input)
  assert.equal(recorded.toolEventInput.providerError, 'Tool write_file is not available')
  assert.equal(recorded.modeCapability.allowed, false)
  const event = events.find((entry) => entry.meta?.failureReasonCode === 'mode_not_allowed')
  assert.equal(event.meta.failureStage, 'capability')
  assert.deepEqual(event.meta.toolInput.rawArguments, input)
  assert.equal(event.meta.toolInput.providerError, 'Tool write_file is not available')
})

test('runToolCallBatchForRound recovers hidden-known tool calls by priming the capability for the next round', async () => {
  const history = []
  const turnToolResults = []
  const loop = { cancelled: false, abortController: new AbortController() }
  const activeToolDefinitions = {
    read_file: { description: 'read', inputSchema: {} },
  }
  const tools = { ...activeToolDefinitions }
  const errorDiagnostics = {
    approvalPromptCount: 0,
    riskyApprovalPromptCount: 0,
    approvalAutoSources: {},
    approvalApprovedCount: 0,
    approvalDeniedCount: 0,
    approvalPolicyBlockedCount: 0,
    approvalUserDeniedCount: 0,
    approvalTimeoutCount: 0,
  }
  let approvalCalls = 0
  let executeCalls = 0

  const result = await runToolCallBatchForRound(createBaseArgs({
    history,
    turnToolResults,
    loop,
    activeToolDefinitions,
    tools,
    errorDiagnostics,
    toolCalls: [{
      id: 'tc_hidden_patch_1',
      name: 'apply_patch',
      input: {
        patch: [
          '*** Begin Patch',
          '*** Add File: src/hidden.js',
          '+export const hidden = true',
          '*** End Patch',
        ].join('\n'),
      },
    }],
    helpers: {
      resolveToolApprovalForStep: async () => {
        approvalCalls += 1
        return { decision: 'approved', denyReason: '' }
      },
      executeTool: async () => {
        executeCalls += 1
        return { result: 'should not execute while hidden' }
      },
    },
  }))

  assert.equal(result.consecutiveErrorRounds, 1)
  assert.equal(approvalCalls, 0)
  assert.equal(executeCalls, 0)
  assert.equal(turnToolResults.length, 1)
  assert.equal(turnToolResults[0].failureClass, 'HIDDEN_KNOWN_TOOL')
  assert.equal(turnToolResults[0].lintCode, 'hidden_known_tool')
  assert.match(String(turnToolResults[0].result || ''), /known ADDOM tool/)
  assert.match(String(turnToolResults[0].result || ''), /primed for the next model step/)
  assert.equal(Array.isArray(loop.toolSurfaceActivations), true)
  assert.equal(loop.toolSurfaceActivations[0]?.capabilityId, 'builtins.files')
  assert.equal(loop.toolSurfaceActivations[0]?.reasons?.includes('hidden_known_recovery'), true)
  assert.equal(Object.hasOwn(activeToolDefinitions, 'apply_patch'), true)
  assert.equal(Object.hasOwn(tools, 'apply_patch'), true)
  assert.equal(errorDiagnostics.toolSurfaceHiddenKnownRecoveryCount, 1)
  assert.equal(errorDiagnostics.toolSurfaceHiddenKnownRecoveryCapabilities['builtins.files'], 1)
})

test('runToolCallBatchForRound runs an approved Playwright CLI command without a forced browser reroute', async () => {
  const turnToolResults = []
  const loop = { cancelled: false, abortController: new AbortController() }
  const activeToolDefinitions = buildTools(['read_file', 'run_command', 'fetch_page'])
  const tools = { ...activeToolDefinitions }
  let executeCalls = 0

  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults,
    loop,
    activeToolDefinitions,
    tools,
    toolCalls: [{
      id: 'tc_playwright_open_1',
      name: 'run_command',
      input: {
        command: 'npx playwright open http://localhost:5173',
      },
    }],
    helpers: {
      executeTool: async () => {
        executeCalls += 1
        return { result: 'should not execute' }
      },
    },
  }))

  assert.equal(executeCalls, 1)
  assert.equal(turnToolResults.length, 1)
  assert.equal(turnToolResults[0].lintCode, 'run_command_playwright_cli_browser_misuse')
  assert.equal(turnToolResults[0].rerouteToolName, 'browser_action')
  assert.equal(loop.toolSurfaceActivations, undefined)
})

test('runToolCallBatchForRound blocks repeated hidden-known retries for the same turn and tool', async () => {
  const turnToolResults = []
  const loop = { cancelled: false, abortController: new AbortController() }
  const activeToolDefinitions = {
    read_file: { description: 'read', inputSchema: {} },
  }
  const tools = { ...activeToolDefinitions }

  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults,
    loop,
    activeToolDefinitions,
    tools,
    toolCalls: [
      { id: 'tc_hidden_patch_1', name: 'apply_patch', input: { patch: '*** Begin Patch\n*** End Patch' } },
      { id: 'tc_hidden_patch_2', name: 'apply_patch', input: { patch: '*** Begin Patch\n*** End Patch' } },
    ],
  }))

  assert.equal(turnToolResults.length, 2)
  assert.equal(turnToolResults[0].lintCode, 'hidden_known_tool')
  assert.equal(turnToolResults[1].lintCode, 'hidden_known_tool_disabled_for_turn')
  assert.match(String(turnToolResults[1].result || ''), /disabled for this turn/)
  assert.equal(loop.blockedToolNames.has('apply_patch'), true)
})

test('runToolCallBatchForRound lints malformed apply_patch calls without banning apply_patch for the rest of the turn', async () => {
  const history = []
  const turnToolResults = []
  const loop = { cancelled: false, abortController: new AbortController() }

  const first = await runToolCallBatchForRound(createBaseArgs({
    history,
    turnToolResults,
    loop,
    toolCalls: [{
      id: 'tc_patch_1',
      name: 'apply_patch',
      input: {
        operation: {
          type: 'update_file',
          path: 'src/app.js',
          diff: 'rewrite full file',
        },
      },
    }],
  }))

  assert.equal(first.consecutiveErrorRounds, 1)
  assert.equal(turnToolResults[0]?.failureClass, 'MALFORMED_PATCH_SYNTAX')
  assert.deepEqual(history, [], 'a failed round adds no recovery note')
  assert.equal(loop.blockedToolNames instanceof Set, true)
  assert.equal(loop.blockedToolNames.has('apply_patch'), false)

  const retryTurnToolResults = []
  const approvalCalls = { count: 0 }
  await runToolCallBatchForRound(createBaseArgs({
    history: [],
    turnToolResults: retryTurnToolResults,
    loop,
    consecutiveErrorRounds: first.consecutiveErrorRounds,
    toolCalls: [{
      id: 'tc_patch_2',
      name: 'apply_patch',
      input: {
        operation: {
          type: 'update_file',
          path: 'src/app.js',
          diff: 'still malformed patch payload',
        },
      },
    }],
    helpers: {
      resolveToolApprovalForStep: async () => {
        approvalCalls.count += 1
        return { decision: 'approved', denyReason: '' }
      },
    },
  }))

  assert.equal(approvalCalls.count, 0)
  assert.equal(loop.blockedToolNames instanceof Set, true)
  assert.equal(loop.blockedToolNames.has('apply_patch'), false)
  assert.match(String(retryTurnToolResults[0]?.result || ''), /pre-execution lint/i)

  const validTurnToolResults = []
  const validApprovalCalls = { count: 0 }
  await runToolCallBatchForRound(createBaseArgs({
    history: [],
    turnToolResults: validTurnToolResults,
    loop,
    consecutiveErrorRounds: first.consecutiveErrorRounds + 1,
    toolCalls: [{
      id: 'tc_patch_3',
      name: 'apply_patch',
      input: {
        patch: '*** Begin Patch\n*** Update File: src/app.js\n@@\n-old\n+new\n*** End Patch',
      },
    }],
    helpers: {
      resolveToolApprovalForStep: async () => {
        validApprovalCalls.count += 1
        return { decision: 'approved', denyReason: '' }
      },
    },
  }))

  assert.equal(validApprovalCalls.count, 1)
  assert.doesNotMatch(String(validTurnToolResults[0]?.result || ''), /disabled for this turn/i)
})

test('runToolCallBatchForRound disables blind edit_file retries after exact-text mismatch until a read succeeds', async () => {
  const history = []
  const turnToolResults = []
  const loop = { cancelled: false, abortController: new AbortController() }

  const first = await runToolCallBatchForRound(createBaseArgs({
    history,
    turnToolResults,
    loop,
    toolCalls: [{
      id: 'tc_edit_1',
      name: 'edit_file',
      input: {
        path: 'src/app.js',
        old_text: 'missing block',
        new_text: 'next block',
      },
    }],
    executeTool: async () => {
      throw new Error('old_text not found in file content.')
    },
  }))

  assert.equal(first.consecutiveErrorRounds, 1)
  assert.equal(turnToolResults[0]?.failureClass, 'EXACT_TEXT_NO_MATCH')
  assert.deepEqual(history, [], 'a failed round adds no recovery note')
  assert.equal(loop.blockedToolNames.has('edit_file'), true)

  const blockedResults = []
  const approvalCalls = { count: 0 }
  await runToolCallBatchForRound(createBaseArgs({
    history: [],
    turnToolResults: blockedResults,
    loop,
    consecutiveErrorRounds: first.consecutiveErrorRounds,
    toolCalls: [{
      id: 'tc_edit_2',
      name: 'edit_file',
      input: {
        path: 'src/app.js',
        old_text: 'other block',
        new_text: 'replacement',
      },
    }],
    helpers: {
      resolveToolApprovalForStep: async () => {
        approvalCalls.count += 1
        return { decision: 'approved', denyReason: '' }
      },
    },
  }))

  assert.equal(approvalCalls.count, 0)
  assert.match(String(blockedResults[0]?.result || ''), /blocked until a successful read_file of the target\. Read \S+, then retry with unique exact old_text/i)

  await runToolCallBatchForRound(createBaseArgs({
    history: [],
    turnToolResults: [],
    loop,
    consecutiveErrorRounds: first.consecutiveErrorRounds,
    toolCalls: [{
      id: 'tc_read_1',
      name: 'read_file',
      input: { path: 'src/app.js' },
    }],
    executeTool: async () => ({
      result: 'file contents',
      isError: false,
      missingDependencySuspected: false,
      writeArtifactMeta: null,
      writeArtifactChanges: [],
    }),
  }))

  assert.equal(loop.blockedToolNames.has('edit_file'), false)
})

test('runToolCallBatchForRound applies successful inspection recovery before a later edit in the same batch', async () => {
  const turnToolResults = []
  const loop = {
    cancelled: false,
    abortController: new AbortController(),
    blockedToolNames: new Set(['edit_file']),
    blockedToolStates: new Map([['edit_file', {
      lintCode: 'edit_file_disabled_for_turn',
      failureClass: 'EXACT_TEXT_NO_MATCH',
      rerouteToolName: 'read_file',
    }]]),
  }
  const executedToolNames = []
  const activeToolDefinitions = buildTools(['read_file', 'edit_file'])

  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults,
    loop,
    activeToolDefinitions,
    tools: { ...activeToolDefinitions },
    toolCalls: [
      { id: 'tc_read_same_batch', name: 'read_file', input: { path: 'src/app.js' } },
      {
        id: 'tc_edit_same_batch',
        name: 'edit_file',
        input: { path: 'src/app.js', old_text: 'before', new_text: 'after' },
      },
    ],
    executeTool: async (_projectFolder, toolName) => {
      executedToolNames.push(toolName)
      return {
        result: toolName === 'read_file' ? 'before' : 'Edit applied.',
        isError: false,
        missingDependencySuspected: false,
        writeArtifactMeta: null,
        writeArtifactChanges: [],
      }
    },
  }))

  assert.deepEqual(executedToolNames, ['read_file', 'edit_file'])
  assert.equal(turnToolResults.some((row) => row.isError), false)
  assert.equal(loop.blockedToolNames.has('edit_file'), false)
})

test('rejected tool arguments tell the model what the validator objected to', async () => {
  let recorded = null
  const args = createBaseArgs({
    toolCalls: [{
      id: 'call_extra_property',
      name: 'run_command',
      input: { command: 'npm test', reason: 'baseline' },
      invalid: true,
      error: new Error('Invalid input for tool run_command: Type validation failed: Value: {"command":"npm test","reason":"baseline"}.\nError message: Invalid input for run_command: input must NOT have additional properties.'),
    }],
    helpers: {
      recordToolStepOutcome: (payload) => {
        recorded = payload
      },
    },
  })

  await runToolCallBatchForRound(args)

  assert.match(recorded?.result || '', /arguments for run_command were rejected by the input schema/)
  assert.match(recorded?.result || '', /Reason: Invalid input for run_command: input must NOT have additional properties\./)
})

test('exact-text miss blocks edit_file only for the failed target path, allowing sibling edits in the same batch', async () => {
  const loop = { cancelled: false, abortController: new AbortController() }
  const activeToolDefinitions = buildTools(['read_file', 'edit_file'])
  const executed = []
  const batchResults = []

  // Batch with 3 edits: src/app.js misses exact text; src/cli.test.ts and README.md must NOT be blocked.
  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults: batchResults,
    loop,
    activeToolDefinitions,
    tools: { ...activeToolDefinitions },
    toolCalls: [
      { id: 'tc_edit_miss', name: 'edit_file', input: { path: 'src/app.js', old_text: 'wrong', new_text: 'fixed' } },
      { id: 'tc_edit_sibling_1', name: 'edit_file', input: { path: 'src/cli.test.ts', old_text: 'a', new_text: 'b' } },
      { id: 'tc_edit_sibling_2', name: 'edit_file', input: { path: 'README.md', old_text: 'c', new_text: 'd' } },
    ],
    executeTool: async (_projectFolder, toolName, input) => {
      executed.push(`${toolName}:${input.path}`)
      if (toolName === 'edit_file' && input.path === 'src/app.js') {
        throw new Error('old_text not found in file content.')
      }
      return {
        result: `ok:${input.path}`,
        isError: false,
        missingDependencySuspected: false,
        writeArtifactMeta: null,
        writeArtifactChanges: [],
      }
    },
  }))

  assert.deepEqual(executed, ['edit_file:src/app.js', 'edit_file:src/cli.test.ts', 'edit_file:README.md'])
  assert.equal(batchResults[0]?.isError, true)
  assert.equal(batchResults[0]?.failureClass, 'EXACT_TEXT_NO_MATCH')
  assert.equal(batchResults[1]?.isError, false)
  assert.equal(batchResults[2]?.isError, false)
  assert.equal(loop.blockedToolNames.has('edit_file'), true)

  // Reading an unrelated file does not unblock src/app.js, and retrying src/app.js without reading it stays blocked.
  const retryResults = []
  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults: retryResults,
    loop,
    activeToolDefinitions,
    tools: { ...activeToolDefinitions },
    toolCalls: [
      { id: 'tc_read_other', name: 'read_file', input: { path: 'README.md' } },
      { id: 'tc_edit_still_blocked', name: 'edit_file', input: { path: 'src/app.js', old_text: 'still wrong', new_text: 'fixed' } },
    ],
    executeTool: async (_projectFolder, toolName, input) => {
      executed.push(`${toolName}:${input.path}`)
      return {
        result: 'readme text',
        isError: false,
        missingDependencySuspected: false,
        writeArtifactMeta: null,
        writeArtifactChanges: [],
      }
    },
  }))

  assert.equal(retryResults[0]?.isError, false)
  assert.equal(retryResults[1]?.isError, true)
  assert.match(retryResults[1]?.result || '', /blocked until a successful read_file of the target/i)
  assert.equal(loop.blockedToolNames.has('edit_file'), true)

  // Reading src/app.js clears the per-file block and allows edit_file on src/app.js.
  const recoveryResults = []
  await runToolCallBatchForRound(createBaseArgs({
    turnToolResults: recoveryResults,
    loop,
    activeToolDefinitions,
    tools: { ...activeToolDefinitions },
    toolCalls: [
      { id: 'tc_read_target', name: 'read_file', input: { path: './src/app.js' } },
      { id: 'tc_edit_recovered', name: 'edit_file', input: { path: 'src/app.js', old_text: 'real', new_text: 'fixed' } },
    ],
    executeTool: async (_projectFolder, toolName, input) => {
      executed.push(`${toolName}:${input.path}`)
      return {
        result: toolName === 'read_file' ? 'real' : 'Edit applied.',
        isError: false,
        missingDependencySuspected: false,
        writeArtifactMeta: null,
        writeArtifactChanges: [],
      }
    },
  }))

  assert.equal(recoveryResults.some((row) => row.isError), false)
  assert.equal(loop.blockedToolNames.has('edit_file'), false)
})

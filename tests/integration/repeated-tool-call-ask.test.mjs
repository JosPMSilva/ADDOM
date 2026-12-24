import test from 'node:test'
import assert from 'node:assert/strict'

import { buildAssistantToolUseMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { runToolCallBatchForRound } from '../../src/main/chat/chat-stream-rounds.mjs'
import { recordRepeatedToolCallBatch } from '../../src/main/chat/repeated-tool-call-guard.mjs'

const LIST_SRC = { id: 'call_list', name: 'list_directory', input: { path: 'src', depth: 1, offset: 0, limit: 100 } }

function finalizeRound(state, round) {
  return finalizeProviderModelRound({
    streamResult: { stopReason: 'tool-calls', text: '', toolCalls: [{ ...LIST_SRC, id: `call_${round}` }], usage: {},
      reasoning: '', reasoningBuffer: '', providerResponseMeta: null },
    errorDiagnostics: { mode: 'execute', requestedToolCount: 0, toolCallCount: 0, usedTools: [], guardrailFailures: [],
      rollingTotalTokens: 0, modelTextualApprovalCueCount: 0 },
    turnStartedAt: Date.now(), rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    buildChatUsagePayload: () => null, emitUsageEvent: () => {}, send: () => {}, persistTimelineEvent: () => {},
    modelContext: {}, promptOccupancyEstimateTokens: 0, round, emitReasoningDone: () => {},
    activeThreadId: 'thread_repeat', activeTurnId: 'turn_repeat', providerId: 'openai', model: 'gpt-test',
    turnReasoningSegments: [], openAIContinuityEnabled: false, updateOpenAIContinuationContext: (value) => value,
    emitOpenAIResponseMeta: () => {}, resolveOpenAIContinuationPersistence: () => ({}),
    repeatedToolCallState: state, recordRepeatedToolCallBatch, maxConsecutiveIdenticalToolRounds: 3,
    pushUniqueRuntimeValue: () => {}, sendTurnState: () => {}, loop: { cancelled: false },
    finalizeRoundWithoutTools: () => {}, touchProjectUsageByThread: () => {}, runPostTurnTasks: () => {},
    projectFolder: '', userMessage: 'Record every file', turnToolResults: [], mode: 'execute', apiKey: '',
    isAbortError: () => false, assistantFinalPhase: 'final_answer', assistantCommentaryPhase: 'commentary',
    buildAssistantToolUseMessage, history: [],
    detectTextualApprovalRequestWithoutToolCall: () => false,
  })
}

test('the same tool batch keeps the turn going: a note at the third round, the user asked from the fourth', () => {
  const state = { lastSignature: '', repeatedCount: 0 }
  const rounds = [1, 2, 3, 4, 5].map(round => finalizeRound(state, round))
  assert.deepEqual(rounds.map(r => r.shouldBreakRoundLoop), [false, false, false, false, false])
  assert.deepEqual(rounds.map(r => r.repeat), [null, null,
    { repeatedCount: 3, askUser: false }, { repeatedCount: 4, askUser: true }, { repeatedCount: 5, askUser: true }])
})

async function runBatch({ repeat, choice = 'end' }) {
  const outcomes = []
  const asked = []
  let executed = 0
  const loop = { cancelled: false, abortController: new AbortController() }
  await runToolCallBatchForRound({
    toolCalls: [LIST_SRC], repeat, loop, sender: null, wid: 0, settings: {}, projectFolder: process.cwd(),
    providerId: 'openai', model: 'gpt-test', activeThreadId: 'thread_repeat', activeTurnId: 'turn_repeat',
    history: [], turnToolResults: [], errorDiagnostics: { approvalAutoSources: {}, toolWorkflowFailureClassCounts: {},
      toolWorkflowLintCodeCounts: {}, toolWorkflowFamilyCounts: {} },
    send: () => {}, persistTimelineEvent: () => {}, sendTurnState: () => {}, emitTurnRuntimeDiagnostics: () => {},
    requestFanoutConfirmation: async () => null,
    helpers: {
      toToolEventInput: (_toolName, input) => input,
      recordToolStepOutcome: (payload) => outcomes.push(payload),
      buildToolResultMessage: (_id, _toolName, toolResult) => ({ role: 'tool', content: toolResult }),
      trimText: (value) => String(value ?? ''), extractRunCommandMeta: () => ({}),
      runDelegationToolCall: async () => ({ handled: false }),
      resolveToolApprovalForStep: async () => ({ decision: 'approved', denyReason: '' }),
      askToContinueRepeatedCall: async (request) => { asked.push(request.repeatedCount); return choice },
      bumpRuntimeCount: () => {}, takeShellWriteSnapshot: async () => null, detectShellWriteArtifactChanges: async () => [],
      executeOpenAILocalRuntimeTool: async () => null, isOpenAILocalRuntimeToolName: () => false,
      executeTool: async () => { executed += 1; return { result: '40 entries' } },
      resolveToolWriteArtifactMeta: async () => null, getBaseRevisionId: () => '', buildMissingDependencyInstallHint: () => '',
      isAbortError: () => false, extractPrefixedMetaFromResultText: () => '',
      recordInspectedPathForTurn: () => {},
    },
  })
  return { outcomes, asked, executed, loop }
}

test('the third identical round is answered with a note and not run', async () => {
  const run = await runBatch({ repeat: { repeatedCount: 3, askUser: false } })
  assert.equal(run.executed, 0)
  assert.deepEqual(run.asked, [])
  assert.equal(run.loop.cancelled, false)
  assert.match(String(run.outcomes[0]?.result), /^list_directory was not run again: .* last 2 steps\. Use the result you already have, or make a different call\.$/)
})

test('from the fourth identical round the user decides: one more round runs the call, End turn ends the turn', async () => {
  const more = await runBatch({ repeat: { repeatedCount: 4, askUser: true }, choice: 'continue' })
  assert.deepEqual(more.asked, [4])
  assert.equal(more.executed, 1)
  assert.equal(more.loop.cancelled, false)

  const end = await runBatch({ repeat: { repeatedCount: 4, askUser: true }, choice: 'end' })
  assert.deepEqual(end.asked, [4])
  assert.equal(end.executed, 0)
  assert.equal(end.loop.cancelled, true)
  assert.match(end.loop.cancelReason, /kept repeating the same tool call/)
})

test('an unanswered repeated-call card ends the turn with its own reason', async () => {
  const { askToContinueRepeatedCall } = await import('../../src/main/chat/chat-tool-approval.mjs')
  const ask = (answer) => askToContinueRepeatedCall({ wid: 0, tc: LIST_SRC, requestApprovalFn: async () => answer })
  assert.equal(await ask({ decision: 'denied', denyReason: 'timeout' }), 'timeout')
  assert.equal(await ask({ decision: 'denied', denyReason: 'user_denied' }), 'end')
  assert.equal(await ask({ decision: 'approved', denyReason: '' }), 'continue')

  const run = await runBatch({ repeat: { repeatedCount: 4, askUser: true }, choice: 'timeout' })
  assert.equal(run.loop.cancelled, true)
  assert.equal(run.loop.cancelReason, 'Ended: the question about a repeated tool call was not answered in time.')
})

test('the repeated-call card asks once with its own warning and no grant', async () => {
  const { confirmOnceWarningKind, isConfirmOnceApproval } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')
  const pending = { toolName: 'list_directory', policy: { type: 'repeated_call_v1', policyDecision: 'prompt', confirmEachTime: true, repeatedCount: 4 } }
  assert.equal(isConfirmOnceApproval(pending), true)
  assert.equal(confirmOnceWarningKind(pending), 'repeatedCall')
})

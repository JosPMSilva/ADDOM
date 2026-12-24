// Compact-and-retry through the real round, not a stub round. The provider rejects the first
// request as too long; the retried round compacts against the smaller window before it sends again,
// the turn's user message goes out once, and the notice names both the smaller window and the
// smaller output allowance.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { runStreamRounds } from '../../src/main/chat/chat-stream-turn-rounds.mjs'
import { emitReasoningDone, finalizeRoundWithoutTools, recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'

function createErrorDiagnostics() {
  return {
    mode: 'execute',
    requestedToolCount: 0,
    toolCallCount: 0,
    usedTools: [],
    guardrailFailures: [],
    rollingTotalTokens: 0,
    modelTextualApprovalCueCount: 0,
    approvalPromptCount: 0,
    riskyApprovalPromptCount: 0,
    approvalAutoSources: {},
    approvalApprovedCount: 0,
    approvalDeniedCount: 0,
    approvalPolicyBlockedCount: 0,
    approvalUserDeniedCount: 0,
    approvalTimeoutCount: 0,
    toolWorkflowLintRejectCount: 0,
    toolWorkflowLintWarnCount: 0,
    toolWorkflowRerouteCount: 0,
    toolWorkflowWrongToolRetryCount: 0,
    toolWorkflowWriteIntentDetected: false,
    toolWorkflowFirstSuccessfulMutationLatencyMs: 0,
    toolWorkflowFailureClassCounts: {},
    toolWorkflowLintCodeCounts: {},
    toolWorkflowFamilyCounts: {},
  }
}

function createToolBatchHelpers({ executeTool = async () => ({ result: 'ok' }) } = {}) {
  return {
    toToolEventInput: (_toolName, input) => input,
    shouldBlockEditFileWithoutInspection: () => ({ blocked: false, message: '' }),
    recordToolStepOutcome,
    buildToolResultMessage,
    trimText: (value) => String(value ?? ''),
    extractRunCommandMeta: () => ({}),
    runDelegationToolCall: async () => ({ handled: false }),
    resolveToolApprovalForStep: async () => ({
      decision: 'approved',
      denyReason: '',
      approvalId: 'approval_test',
      approvalPromptShown: false,
      approvalPromptSource: '',
      approvalPromptAction: 'approve',
      approvalPolicy: null,
      hostFullAccessApprovedForTurn: false,
      runCommandPolicyActivityMeta: {},
      browserActionPolicyActivityMeta: {},
    }),
    bumpRuntimeCount: () => {},
    takeShellWriteSnapshot: async () => null,
    detectShellWriteArtifactChanges: async () => [],
    executeOpenAILocalRuntimeTool: async () => null,
    isOpenAILocalRuntimeToolName: () => false,
    executeTool,
    resolveToolWriteArtifactMeta: async () => null,
    getBaseRevisionId: () => '',
    buildMissingDependencyInstallHint: () => '',
    isAbortError: () => false,
    extractPrefixedMetaFromResultText: () => '',
    recordInspectedPathForTurn: () => {},
  }
}

function createRoundHelpers({
  createStreamWithTools = async () => ({
    stopReason: 'stop',
    text: '',
    toolCalls: [],
    usage: null,
    reasoning: '',
  }),
  toolBatchHelpers = createToolBatchHelpers(),
} = {}) {
  return {
    getApiKey: () => '',
    getCachedModelCapabilities: () => null,
    buildPreCallContinuityInput: () => ({
      preCallOccupancyEstimateTokens: 0,
      continuityInput: null,
    }),
    compactHistoryForContextWindow: async () => ({ history: [] }),
    applyCompactionIfNeeded: () => false,
    estimateHistoryTokens: () => 0,
    resolveOpenAIThreadContinuation: () => null,
    pushUniqueRuntimeValue: (target, value) => {
      if (!Array.isArray(target)) return
      if (!target.includes(value)) target.push(value)
    },
    upsertOpenAIThreadState: () => {},
    prepareOpenAIBackgroundTurn: async () => ({ eligible: false }),
    createOpenAIBackgroundJob: async () => ({}),
    finalizeOpenAIBackgroundJob: () => {},
    buildChatUsagePayload: () => null,
    emitUsageEvent: () => {},
    emitReasoningDone,
    updateOpenAIContinuationContext: (context) => context,
    resolveOpenAIContinuationPersistence: () => ({}),
    recordRepeatedToolCallBatch: () => ({ blocked: false }),
    finalizeRoundWithoutTools,
    buildAssistantToolUseMessage,
    createStreamWithTools,
    detectTextualApprovalRequestWithoutToolCall: () => false,
    touchProjectUsageByThread: () => {},
    runPostTurnTasks: () => {},
    asTokenCount: (value) => Number(value || 0) || 0,
    isAbortError: () => false,
    toolBatchHelpers,
  }
}


const USER_REQUEST = 'Summarise the build log and answer.'
const tokensOf = rows => rows.reduce((sum, row) => sum + Math.ceil(JSON.stringify(row.content ?? '').length / 4), 0)
const tooLong = () => Object.assign(new Error('prompt is too long: 210000 tokens > 200000 maximum'), { statusCode: 400 })

test('a too-long reply compacts the retried round to the smaller window and sends the user message once', async () => {
  const filler = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `older turn ${i} `.repeat(2500) }))
  const history = [{ role: 'system', content: 'You are ADDOM.' }, ...filler, { role: 'user', content: USER_REQUEST }]
  const sentHistories = [], compactions = [], persisted = []
  const errorDiagnostics = createErrorDiagnostics()
  await runStreamRounds({
    loop: { cancelled: false, abortController: new AbortController() }, sender: null, wid: 0, settings: {}, history,
    rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 }, userMessage: USER_REQUEST, mode: 'chat',
    projectFolder: process.cwd(), providerId: 'anthropic', model: 'claude-sonnet-4-6', adapterProfile: null, apiKey: 'test-key', options: {},
    tools: {}, activeToolDefinitions: {}, modelContext: { limitTokens: 200000, maxOutputTokens: 64000 }, continuityRuntime: null,
    providerRuntimeSettings: null, activeProjectId: 'project_r4', activeThreadId: 'thread_r4', activeTurnId: 'turn_r4',
    activeAssistantMessageId: 'message_r4', assistantFinalPhase: 'final_answer',
    assistantCommentaryPhase: 'commentary', repeatedToolCallState: { lastSignature: '', repeatedCount: 0 }, errorDiagnostics,
    turnStartedAt: Date.now(), send: () => {}, sendCancelled: () => {}, sendNotice: () => {}, sendTurnState: () => {},
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }), emitTurnRuntimeDiagnostics: () => {},
    requestFanoutConfirmation: async () => null, turnToolResults: [], turnReasoningSegments: [], maxToolRounds: 4,
    maxConsecutiveErrorRounds: 3, maxConsecutiveIdenticalToolRounds: 3,
    helpers: { ...createRoundHelpers({
      createStreamWithTools: async (_providerId, _apiKey, messages) => {
        sentHistories.push(messages.map(row => ({ ...row })))
        if (sentHistories.length === 1) throw tooLong()
        return { stopReason: 'stop', text: 'Final answer.', toolCalls: [], usage: null, reasoning: '' }
      } }),
      estimateHistoryTokens: tokensOf,
      // The engine is stubbed; it keeps the system row and the newest rows that fit the budget it is given.
      compactHistoryForContextWindow: async (rows, settings = {}) => {
        const budget = Number(settings.contextBudget?.inputCeilingTokens || settings.modelLimit || 0)
        compactions.push({ budget, before: tokensOf(rows) })
        const kept = [rows[0]]
        for (const row of rows.slice(1).reverse()) if (tokensOf([...kept, row]) <= budget * 0.5) kept.splice(1, 0, row)
        rows.splice(0, rows.length, ...kept)
        return { compacted: true, history: rows }
      } },
  })
  assert.equal(sentHistories.length, 2, 'one rejected send, one retry')
  const [first, second] = sentHistories
  assert.ok(tokensOf(second) < tokensOf(first), `retry ${tokensOf(second)} must be smaller than the rejected ${tokensOf(first)}`)
  const retry = errorDiagnostics.providerContextLimitRetry
  assert.ok(retry, 'the retry is recorded')
  assert.ok(tokensOf(second) <= retry.limitTokens, `retry ${tokensOf(second)} must fit the ${retry.limitTokens}-token window`)
  assert.ok(compactions.some(c => c.budget > 0 && c.budget <= retry.limitTokens), JSON.stringify(compactions))
  for (const sent of sentHistories) assert.equal(sent.filter(row => row.role === 'user' && row.content === USER_REQUEST).length, 1)
  const notice = persisted.find(entry => entry.payload?.meta?.type === 'provider_context_limit_retry')
  assert.ok(notice)
  assert.match(notice.payload.content, /output allowance/)
  assert.ok(notice.payload.meta.retryMaxOutputTokens > 0 && notice.payload.meta.retryMaxOutputTokens < 64000)
})

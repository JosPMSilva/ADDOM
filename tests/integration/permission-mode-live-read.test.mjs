import test from 'node:test'
import assert from 'node:assert/strict'

import { runToolCallBatchForRound } from '../../src/main/chat/chat-stream-rounds.mjs'

test('a mode switched to Ask during a turn applies to the very next approval', async () => {
  const sendEvents = []
  const timelineEvents = []
  const turnStateEvents = []
  const toolOutcomeRecords = []
  const history = []
  const turnToolResults = []
  const seenModes = []
  let storedMode = 'full_access'
  const loop = { cancelled: false, cancelReason: '', readPermissionMode: () => storedMode }

  await runToolCallBatchForRound({
    toolCalls: [
      { id: 'tool_call_1', name: 'write_file', input: { path: 'src/one.txt', content: 'one' } },
      { id: 'tool_call_2', name: 'write_file', input: { path: 'src/two.txt', content: 'two' } },
    ],
    loop,
    sender: null,
    wid: 7,
    settings: { permissionMode: 'full_access' },
    permissionMode: 'full_access',
    projectFolder: process.cwd(),
    providerId: 'openai',
    model: 'gpt-test',
    activeThreadId: 'thread_approval_recovery',
    activeTurnId: 'turn_approval_recovery',
    history,
    turnToolResults,
    errorDiagnostics: {
      approvalPromptCount: 0,
      riskyApprovalPromptCount: 0,
      approvalAutoSources: {},
      approvalApprovedCount: 0,
      approvalDeniedCount: 0,
      approvalPolicyBlockedCount: 0,
      approvalUserDeniedCount: 0,
      approvalTimeoutCount: 0,
    },
    send: (channel, payload) => {
      sendEvents.push({ channel, payload })
    },
    persistTimelineEvent: (kind, payload) => {
      timelineEvents.push({ kind, payload })
    },
    sendTurnState: (state, payload) => {
      turnStateEvents.push({ state, payload })
    },
    emitTurnRuntimeDiagnostics: () => {},
    requestFanoutConfirmation: async () => null,
    helpers: {
      toToolEventInput: (_toolName, input) => input,
      shouldBlockEditFileWithoutInspection: () => ({ blocked: false, message: '' }),
      recordToolStepOutcome: (payload) => {
        toolOutcomeRecords.push(payload)
        turnToolResults.push({
          toolName: payload.tc?.name,
          decision: payload.decision,
          denyReason: payload.denyReason,
          isError: payload.isError,
          result: payload.result,
        })
      },
      buildToolResultMessage: (_id, _toolName, toolResult) => ({ role: 'tool', content: toolResult }),
      trimText: (value) => String(value ?? ''),
      extractRunCommandMeta: () => ({}),
      runDelegationToolCall: async () => ({ handled: false }),
      resolveToolApprovalForStep: async ({ settings }) => {
        seenModes.push(settings.permissionMode)
        storedMode = 'ask' // the user switches to Ask while the first tool waits
        return {
        cancelled: false,
        approvalId: 'approval_renderer_lost',
        approvalPolicy: null,
        approvalPromptSource: '',
        approvalPromptAction: 'prompt',
        approvalPromptShown: true,
        decision: 'denied',
        denyReason: 'user_denied',
        runCommandPolicyActivityMeta: {},
        browserActionPolicyActivityMeta: {},
        approvalEffectiveCommandSafety: null,
        approvalCommandSafetyOverride: null,
        hostFullAccessApprovedForTurn: false,
        }
      },
      bumpRuntimeCount: (target, key) => {
        target[key] = (Number(target[key] || 0) || 0) + 1
      },
      takeShellWriteSnapshot: async () => null,
      detectShellWriteArtifactChanges: async () => [],
      executeOpenAILocalRuntimeTool: async () => '',
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: async () => '',
      resolveToolWriteArtifactMeta: () => null,
      getBaseRevisionId: () => '',
      buildMissingDependencyInstallHint: () => '',
      isAbortError: () => false,
      extractPrefixedMetaFromResultText: () => '',
      recordInspectedPathForTurn: () => {},
    },
  })


  assert.deepEqual(seenModes, ['full_access', 'ask'])
  void sendEvents; void timelineEvents; void turnStateEvents; void toolOutcomeRecords; void history
})

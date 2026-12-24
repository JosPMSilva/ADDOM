import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { isNetworkApprovalAction } from '../../src/main/chat/network-approval-state.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'
import { collectTurnCompletionSignals } from '../../src/renderer/store/chat/turn-status-classifier.mjs'

test('a prior host grant cannot bypass the network denial in the ADDOM executor', async () => {
  const result = await resolveToolApprovalForStep({
    tc: { name: 'run_command' }, toolInput: { command: 'curl https://example.com' },
    projectFolder: process.cwd(), loop: { networkDeniedForTurn: true },
    settings: { permissionMode: 'ask', commandSafety: {} },
    hostFullAccessApprovedForTurn: true,
  })
  assert.equal(result.decision, 'denied')
  assert.equal(result.denyReason, 'network_denied_for_turn')
  assert.equal(result.approvalPromptShown, false)
})

test('a turn-wide network block states its real reason and is not reported as a user decision', () => {
  const denied = buildDeniedToolCallResult({ toolName: 'run_command', denyReason: 'network_denied_for_turn' })
  assert.equal(denied.isError, false)
  assert.match(denied.result, /Network action blocked for this turn: run_command did not run and no approval was shown/)
  assert.doesNotMatch(denied.result, /denied by user/)
  assert.equal(resolveToolFailureDiagnostics({ decision: 'denied', denyReason: 'network_denied_for_turn', isError: denied.isError, result: denied.result }).failureReasonCode, 'network_denied_for_turn')
})

test('a turn-wide network block is a restriction on the turn, not a failed turn', () => {
  const signals = collectTurnCompletionSignals([{ type: 'result', decision: 'denied', denyReason: 'network_denied_for_turn', isError: false }])
  assert.equal(signals.hasNonFatalRestriction, true)
  assert.equal(signals.hasFatalError, false)
})

test('variable-URL PowerShell aliases and remote CLI commands remain network actions after Deny', () => {
  for (const command of ['iwr $url', 'irm -Uri $url', 'gh api repos/example/project', 'ssh example.com hostname', 'scp src/math.js example.com:math.js']) {
    assert.equal(isNetworkApprovalAction({ toolName: 'run_command', toolInput: { command } }), true, command)
    assert.equal(resolveToolApprovalPromptDecision({
      toolName: 'run_command', toolInput: { command }, permissionMode: 'autonomy',
      networkApprovalState: { networkDeniedForTurn: true },
    }).action, 'deny', command)
  }
})

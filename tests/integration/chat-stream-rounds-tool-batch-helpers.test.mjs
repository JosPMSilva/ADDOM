import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDeniedToolCallResult,
  updateToolBatchFailureState,
} from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'

test('user-denied approvals stay non-fatal', () => {
  const denied = buildDeniedToolCallResult({
    toolName: 'git_status',
    denyReason: 'user_denied',
  })

  assert.equal(denied.isError, false)
  assert.equal(denied.result, 'Tool call denied by user: git_status. It did not run and nothing changed. Tell the user it was declined; do not report it as done.')
})

test('timeout, cancellation, missing renderer and hard policy blocks all report non-execution', () => {
  for (const denyReason of ['timeout', 'cancelled', 'renderer_unavailable', 'policy_denied']) {
    const result = buildDeniedToolCallResult({ toolName: 'run_command', denyReason })
    assert.match(result.result, /This tool call did not run\./, denyReason)
  }
})

test('user-denied rounds do not count as consecutive error rounds', () => {
  const loop = {}

  const nextRounds = updateToolBatchFailureState({
    roundResults: [{
      decision: 'denied',
      isError: false,
      toolName: 'git_status',
    }],
    loop,
    consecutiveErrorRounds: 0,
  })

  assert.equal(nextRounds, 0)
})

test('policy-denied rounds do not count as repeated execution failures', () => {
  const loop = {}

  const nextRounds = updateToolBatchFailureState({
    roundResults: [{
      decision: 'denied',
      isError: true,
      failureClass: 'PERMISSION_DENIED',
      toolName: 'git_checkout_file',
    }],
    loop,
    consecutiveErrorRounds: 0,
  })

  assert.equal(nextRounds, 0)
})

test('only the same execution failure in consecutive rounds extends the streak', () => {
  const loop = {}
  let count = 0
  const fail = (toolName, result, failureReasonCode = '') => {
    count = updateToolBatchFailureState({ loop, consecutiveErrorRounds: count,
      roundResults: [{ toolName, result, failureReasonCode, isError: true, decision: 'approved' }],
    })
    return count
  }
  assert.equal(fail('browser_action', 'SyntaxError: bad JavaScript'), 1)
  assert.equal(fail('browser_action', 'Invalid arguments'), 1)
  assert.equal(fail('browser_action', 'Invalid arguments'), 2)
  assert.equal(fail('run_command', 'Invalid arguments'), 1)
  assert.equal(fail('run_command', 'Invalid arguments'), 2)
  assert.equal(fail('run_command', 'Invalid arguments'), 3)
  assert.equal(updateToolBatchFailureState({ loop, consecutiveErrorRounds: count,
    roundResults: [{ toolName: 'run_command', isError: false }] }), 0)
  assert.equal(fail('run_command', 'Invalid arguments'), 1)
})

test('mixed batches retain malformed patch failure accounting without extending the all-error streak', () => {
  const loop = {}
  const errorDiagnostics = {}
  const mixedRound = [
    { toolName: 'read_file', decision: 'approved', isError: false, failureClass: '' },
    { toolName: 'apply_patch', decision: 'approved', isError: true, failureClass: 'MALFORMED_PATCH_SYNTAX' },
  ]

  const first = updateToolBatchFailureState({
    roundResults: mixedRound,
    loop,
    consecutiveErrorRounds: 2,
    errorDiagnostics,
  })
  const second = updateToolBatchFailureState({
    roundResults: mixedRound,
    loop,
    consecutiveErrorRounds: first,
    errorDiagnostics,
  })

  assert.equal(first, 0)
  assert.equal(second, 0)
  assert.equal(loop.malformedPatchFailureCount, 2)
  assert.equal(errorDiagnostics.toolWorkflowApplyPatchRetryAllowedCount, 1)
})

test('mixed batches block exact-edit retries unless a later successful inspection changes the precondition', () => {
  const mismatch = {
    toolName: 'edit_file',
    decision: 'approved',
    isError: true,
    failureClass: 'EXACT_TEXT_NO_MATCH',
  }
  const unrelatedSuccess = {
    toolName: 'git_status',
    decision: 'approved',
    isError: false,
    failureClass: '',
  }
  const successfulInspection = {
    toolName: 'read_file',
    decision: 'approved',
    isError: false,
    failureClass: '',
  }

  const unrelatedLoop = {}
  updateToolBatchFailureState({
    roundResults: [mismatch, unrelatedSuccess],
    loop: unrelatedLoop,
  })
  assert.equal(unrelatedLoop.blockedToolNames.has('edit_file'), true)

  const recoveredLoop = {}
  updateToolBatchFailureState({
    roundResults: [mismatch, successfulInspection],
    loop: recoveredLoop,
  })
  assert.equal(recoveredLoop.blockedToolNames.has('edit_file'), false)

  const laterFailureLoop = {}
  updateToolBatchFailureState({
    roundResults: [successfulInspection, mismatch],
    loop: laterFailureLoop,
  })
  assert.equal(laterFailureLoop.blockedToolNames.has('edit_file'), true)
})

test('only a successful apply_patch resets malformed patch recovery state', () => {
  const loop = { malformedPatchFailureCount: 1 }
  updateToolBatchFailureState({
    roundResults: [{
      toolName: 'read_file',
      decision: 'approved',
      isError: false,
      failureClass: '',
    }],
    loop,
  })
  assert.equal(loop.malformedPatchFailureCount, 1)

  updateToolBatchFailureState({
    roundResults: [{
      toolName: 'apply_patch',
      decision: 'approved',
      isError: false,
      failureClass: '',
    }],
    loop,
  })
  assert.equal(loop.malformedPatchFailureCount, 0)
})

test('a check ADDOM ran before any approval is never reported as the user declining', () => {
  const blocked = buildDeniedToolCallResult({ toolName: 'apply_artifact_revision', denyReason: 'artifact_revision_scope_unverified',
    approvalPolicy: { hints: ['The staged revision no longer matches its target file.'] } })
  assert.equal(blocked.isError, true)
  assert.doesNotMatch(blocked.result, /denied by user|declined it\b(?!\.)/)
  assert.match(blocked.result, /blocked by ADDOM before any approval \(artifact_revision_scope_unverified\)/)
  assert.match(blocked.result, /The user did not decline it\./)
  assert.match(blocked.result, /no longer matches its target file/)
})

test('expired approvals tell the model nobody answered and forbid resending or bypassing approval', () => {
  const expired = buildDeniedToolCallResult({ toolName: 'run_command', denyReason: 'timeout' })
  assert.equal(expired.isError, false)
  assert.match(expired.result, /No one answered the approval prompt before it timed out\./)
  assert.match(expired.result, /This tool call did not run\./)
  assert.match(expired.result, /Do not resend the same call unchanged or try to route around approval\./)
  assert.match(expired.result, /Continue with work that needs no approval/)
  assert.doesNotMatch(expired.result, /split off|drop the part/i)
})

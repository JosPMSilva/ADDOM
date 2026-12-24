import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatDelegationText,
  formatDelegationToolOutput,
  applyDelegationEnvelopeTexts,
} from '../../src/main/moa/delegation-summary.mjs'

const SAMPLE_ENVELOPE = {
  status: 'completed',
  pattern: 'parallel',
  durationMs: 12_000,
  taskCount: 2,
  plannedTaskCount: 2,
  executedTaskCount: 2,
  usage: { totalTokens: 100, inputTokens: 80, outputTokens: 20, reasoningTokens: 5 },
  summary: {
    completed: 2,
    failed: 0,
    timeout: 0,
    stale: 0,
    aborted: 0,
    budgetExceeded: 0,
    rateLimited: 0,
    notFound: 0,
    missingApiKey: 0,
    stagedWrites: 0,
  },
  agents: [
    {
      taskId: 'task_1',
      role: 'Security Reviewer',
      roleId: 'role_sec',
      status: 'completed',
      output: 'Security Reviewer is ALIVE.',
    },
    {
      taskId: 'task_2',
      role: 'Docs Writer',
      roleId: 'role_docs',
      status: 'completed',
      output: 'Docs Writer is ALIVE.',
    },
  ],
  stagedChanges: [],
  errors: [],
}

test('formatDelegationToolOutput is compact and omits the legacy ledger markers', () => {
  const text = formatDelegationToolOutput(SAMPLE_ENVELOPE)
  assert.match(text, /<delegation\b/)
  assert.match(text, /state="completed"/)
  assert.match(text, /Security Reviewer/)
  assert.match(text, /Docs Writer/)
  assert.match(text, /ALIVE/)
  assert.doesNotMatch(text, /AGENT DELEGATION RESULTS/)
  assert.doesNotMatch(text, /Role ID:/)
  assert.doesNotMatch(text, /Token usage:/)
})

test('applyDelegationEnvelopeTexts keeps ledger as debugText and compact as text', () => {
  const envelope = applyDelegationEnvelopeTexts({ ...SAMPLE_ENVELOPE })
  assert.doesNotMatch(String(envelope.text || ''), /AGENT DELEGATION RESULTS/)
  assert.match(String(envelope.debugText || ''), /AGENT DELEGATION RESULTS/)
  assert.equal(envelope.text, formatDelegationToolOutput(envelope))
  assert.equal(envelope.debugText, formatDelegationText(envelope))
})

test('delegation text tells the orchestrator which provider and model ran each agent', () => {
  const text = formatDelegationText({
    status: 'completed',
    agents: [
      { taskId: 'task_review', role: 'Reviewer', providerId: 'deepseek', model: 'deepseek-flash', status: 'completed', output: 'Done.' },
      { taskId: 'task_tests', role: 'Test Author', status: 'completed', output: 'Done.' },
    ],
    summary: { completed: 2 },
  })
  assert.match(text, /\[AGENT: Reviewer\][^\n]*\n(?:[^\n]*\n)*?Provider \/ model: deepseek \/ deepseek-flash/)
  assert.equal(text.match(/Provider \/ model:/g).length, 1)
})

test('a delegation with staged agent changes tells the orchestrator to review and apply them', () => {
  const output = formatDelegationToolOutput({
    status: 'completed',
    summary: { completed: 1 },
    agents: [{
      role: 'Test Author',
      status: 'completed',
      output: 'Added tests.',
      stagedChanges: [{ filePath: 'backend/tests/a.test.js', revisionId: 'a_1', changeType: 'write_file' }],
    }],
  })
  assert.match(output, /<staged_changes>\n- backend\/tests\/a\.test\.js by Test Author: revision a_1\n<\/staged_changes>/)
  assert.match(output, /apply_artifact_revision/)
  const plain = formatDelegationToolOutput({ status: 'completed', summary: { completed: 1 }, agents: [{ role: 'Reviewer', status: 'completed', output: 'Fine.' }] })
  assert.doesNotMatch(plain, /staged_changes/)
})

test('agents stopped by the user or an app quit are reported as stopped, not failed', () => {
  const text = formatDelegationToolOutput({
    ...SAMPLE_ENVELOPE,
    status: 'cancelled',
    summary: { ...SAMPLE_ENVELOPE.summary, completed: 0, failed: 0, aborted: 2 },
  })
  assert.match(text, /<summary>cancelled: 0 completed, 0 failed, 2 stopped, \d+ agent\(s\)\.<\/summary>/)
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { buildFetchPagePolicy } from '../../src/main/chat/fetch-page-approval-policy.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'

test('fetch_page policy refuses localhost and private-address literals only', () => {
  for (const url of [
    'http://localhost:3000/api/health',
    'http://app.localhost/',
    'http://127.0.0.1:8080/',
    'http://192.168.1.10/',
    'http://[::1]:3000/',
    'http://169.254.169.254/latest/meta-data',
  ]) {
    const policy = buildFetchPagePolicy({ url })
    assert.equal(policy?.policyDecision, 'deny', url)
    assert.match(policy.hints[0], /run_command/, url)
  }
  for (const url of ['https://github.com/mholt/PapaParse', 'https://8.8.8.8/']) {
    assert.equal(buildFetchPagePolicy({ url }), null, url)
  }
})

async function resolveFetch(url, permissionMode = 'ask') {
  let prompted = 0
  const result = await resolveToolApprovalForStep({
    sender: null,
    wid: 1,
    tc: { id: 'call_1', name: 'fetch_page', input: { url, reason: 'check' } },
    toolInput: { url, reason: 'check' },
    toolEventInput: { url },
    stepId: 'step_1',
    stepSequence: 1,
    stepStartedAt: Date.now(),
    activeThreadId: 'thread_fetch_local',
    activeTurnId: 'turn_fetch_local',
    projectFolder: process.cwd(),
    loop: {},
    settings: { permissionMode, commandSafety: {} },
    send: () => {},
    persistTimelineEvent: () => {},
    requestApprovalFn: async () => { prompted += 1; return { decision: 'approved' } },
  })
  return { result, prompted }
}

test('a localhost fetch_page is refused without asking the user, with guidance for the model', async () => {
  for (const mode of ['ask', 'autonomy', 'full_access']) {
    const { result, prompted } = await resolveFetch('http://localhost:3000/api/health', mode)
    assert.equal(prompted, 0, mode)
    assert.equal(result.approvalPromptShown, false, mode)
    assert.equal(result.decision, 'denied', mode)
    assert.equal(result.denyReason, 'policy_denied', mode)
    const denied = buildDeniedToolCallResult({ toolName: 'fetch_page', denyReason: result.denyReason, approvalPolicy: result.approvalPolicy })
    assert.equal(denied.isError, true)
    assert.match(denied.result, /localhost:3000 is a local or private address/)
  }
})

test('a public fetch_page still asks in Ask mode', async () => {
  const { result, prompted } = await resolveFetch('https://github.com/mholt/PapaParse')
  assert.equal(prompted, 1)
  assert.equal(result.decision, 'approved')
  assert.equal(result.approvalPolicy, null)
})


test('invalid URLs and unsupported schemes fail before approval in every mode', async () => {
  for (const mode of ['ask', 'autonomy', 'full_access']) {
    for (const url of ['', 'not a url', 'file:///document.txt', 'ftp://example.com/file', 'javascript:alert(1)', 'addom://capabilities/index.md', 'addom://Capabilities/index.md']) {
      const { result, prompted } = await resolveFetch(url, mode)
      assert.equal(prompted, 0, `${mode} ${url}`)
      assert.equal(result.decision, 'denied', `${mode} ${url}`)
      const denied = buildDeniedToolCallResult({ toolName: 'fetch_page', denyReason: result.denyReason, approvalPolicy: result.approvalPolicy })
      assert.match(denied.result, /http|https/)
      if (url.startsWith('addom:')) assert.match(denied.result, /read_file.*addom:\/\/capabilities\/index\.md/)
    }
  }
})

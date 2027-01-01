import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-turn-grants-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const { recordApprovalGrant, resolveApprovalGrantOptions, resolveApprovalGrantSource, clearApprovalTurnGrants }
  = await import('../../src/main/chat/approval-grants.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { WEB_AND_COMMAND_TOOLS } = await import('../../src/main/tools/tool-definitions-web.mjs')
const { runChatStreamWithFailureBoundary } = await import('../../src/main/ipc-handlers/chat-stream-entrypoint.mjs')
test.after(() => fs.rmSync(fixture, { recursive: true, force: true }))

const scope = { threadId: 'browser-thread', turnId: 'browser-turn', projectFolder: fixture, toolName: 'browser_action' }
const policy = { type: 'browser_action_policy_v1', action: 'navigate', targetOrigin: 'http://localhost:3000',
  targetClass: 'private_network', approvalClass: 'browser_private_network', policyDecision: 'prompt', elevated: false }

test('browser turn grants require explicit consent and are limited to ordinary actions on one origin', async () => {
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  assert.deepEqual(resolveApprovalGrantOptions({ ...scope, policy }), { restOfTurn: true, alwaysAllowCommand: false })
  assert.equal(await recordApprovalGrant({ ...scope, policy, approvalMeta: {} }), '')
  assert.equal(resolveApprovalGrantSource({ ...scope, policy }), '')
  assert.equal(await recordApprovalGrant({ ...scope, policy, approvalMeta: { grant: { scope: 'rest_of_turn' } } }), 'turn_grant')
  for (const action of ['navigate', 'inspect', 'read_text', 'click', 'type', 'find_elements', 'list_options',
    'console_messages', 'network_errors', 'screenshot', 'scroll', 'wait_for', 'get_page_info',
    'select_option', 'hover', 'accessibility_tree']) {
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...policy, action } }), 'turn_grant', action)
  }
  for (const action of ['upload_file', 'execute_js', 'start_recording', 'unknown']) {
    const excluded = { ...policy, action }
    assert.deepEqual(resolveApprovalGrantOptions({ ...scope, policy: excluded }), { restOfTurn: false, alwaysAllowCommand: false })
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: excluded }), '', action)
    assert.equal(await recordApprovalGrant({ ...scope, policy: excluded, approvalMeta: { grant: { scope: 'rest_of_turn' } } }), '')
  }
  for (const changed of [
    { turnId: 'next-turn' }, { threadId: 'another-thread' }, { projectFolder: path.join(fixture, 'another-project') },
    { policy: { ...policy, targetOrigin: 'http://localhost:3001' } },
    { policy: { ...policy, targetOrigin: 'https://localhost:3000' } },
    { policy: { ...policy, targetOrigin: '' } },
    { policy: { ...policy, targetOrigin: 'file:///private/file' } },
    { policy: { ...policy, policyDecision: 'deny' } },
    { policy: { ...policy, elevated: true } },
  ]) assert.equal(resolveApprovalGrantSource({ ...scope, policy, ...changed }), '')
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  assert.equal(resolveApprovalGrantSource({ ...scope, policy }), '')
})

test('allowing one field covers the rest of that form, and nothing else', async () => {
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  const documentIdentity = { pageId: 1, documentUrl: 'http://localhost:3000/apply', documentTimeOrigin: 10 }
  const field = { ...policy, action: 'type', form: 'form-1', documentIdentity }
  assert.equal(await recordApprovalGrant({ ...scope, policy: field, approvalMeta: null }), '')
  for (const action of ['type', 'select_option', 'click']) {
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...field, action } }), 'turn_grant', action)
  }
  const button = { ...field, action: 'click', form: '' }
  for (const changed of [
    { policy: button }, { policy: { ...button, action: 'press' } }, { policy: { ...field, form: 'form-2' } },
    { policy: { ...field, documentIdentity: { ...documentIdentity, documentTimeOrigin: 20 } } },
    { policy: { ...field, documentIdentity: { ...documentIdentity, pageId: 2 } } },
    { policy: { ...field, targetOrigin: 'http://localhost:3001' } }, { turnId: 'next-turn' },
  ]) assert.equal(resolveApprovalGrantSource({ ...scope, policy: field, ...changed }), '')
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
})

test("a browser turn grant follows a site's own apex <-> www redirect but no other host", async () => {
  const site = { ...policy, targetOrigin: 'https://addom.app', targetClass: 'public_network', approvalClass: 'browser_public_network' }
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  assert.equal(await recordApprovalGrant({ ...scope, policy: site, approvalMeta: { grant: { scope: 'rest_of_turn' } } }), 'turn_grant')
  assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...site, action: 'inspect', targetOrigin: 'https://www.addom.app' } }), 'turn_grant')
  for (const targetOrigin of ['https://docs.addom.app', 'http://www.addom.app', 'https://www.addom.app:8443', 'https://wwwaddom.app']) {
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...site, targetOrigin } }), '', targetOrigin)
  }
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
})

test('a plain Allow on a site lets the rest of the turn read that page without a new card', async () => {
  // After one approved navigate, these must not each ask again: inspect, console, screenshot, click,
  // read_text and type.
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  assert.equal(await recordApprovalGrant({ ...scope, policy, approvalMeta: { decision: 'approved' } }), '')
  for (const action of ['inspect', 'read_text', 'find_elements', 'list_options', 'console_messages', 'network_errors',
    'screenshot', 'get_page_info', 'accessibility_tree']) {
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...policy, action } }), 'turn_grant', action)
  }
  // Anything that sends a request or changes the page still asks.
  for (const action of ['navigate', 'click', 'type', 'select_option', 'scroll', 'hover', 'wait_for', 'execute_js', 'upload_file']) {
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...policy, action } }), '', action)
  }
  for (const changed of [
    { turnId: 'next-turn' }, { projectFolder: path.join(fixture, 'another-project') },
    { policy: { ...policy, action: 'read_text', targetOrigin: 'http://localhost:3001' } },
  ]) assert.equal(resolveApprovalGrantSource({ ...scope, policy: { ...policy, action: 'read_text' }, ...changed }), '')
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
})

test('common approval pipeline reuses a browser turn grant but a network denial takes precedence', async () => {
  let prompts = 0
  const loop = {}
  const options = { tc: { name: 'browser_action' }, projectFolder: fixture,
    activeThreadId: 'pipeline-thread', activeTurnId: 'pipeline-turn', loop,
    settings: { permissionMode: 'ask', commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: async (...args) => {
      prompts += 1
      assert.deepEqual(args.at(-1).grantOptions, { restOfTurn: true, alwaysAllowCommand: false })
      return { decision: 'approved', approvalMeta: { grant: { scope: 'rest_of_turn' } } }
    } }
  const navigate = async (url) => resolveToolApprovalForStep({ ...options, toolInput: { action: 'navigate', url } })
  assert.equal((await navigate('http://127.0.0.1:3000/first')).approvalPromptShown, true)
  const second = await navigate('http://127.0.0.1:3000/second')
  assert.equal(second.decision, 'approved')
  assert.equal(second.approvalPromptShown, false)
  assert.equal(second.browserActionPolicyActivityMeta.browserActionPolicy.autoApprovedBy, 'turn_grant')
  assert.equal(prompts, 1)
  assert.equal((await navigate('http://127.0.0.1:3001/')).approvalPromptShown, true)
  loop.networkDeniedForTurn = true
  const denied = await navigate('http://127.0.0.1:3000/third')
  assert.equal(denied.decision, 'denied')
  assert.equal(denied.denyReason, 'network_denied_for_turn')
  assert.equal(denied.approvalPromptShown, false)
  assert.equal(prompts, 2)
  clearApprovalTurnGrants('pipeline-thread', 'pipeline-turn')
})

test('turn teardown clears grants after completion and interruption', async () => {
  for (const interrupted of [false, true]) {
    await runChatStreamWithFailureBoundary({ payload: { threadId: scope.threadId, turnId: scope.turnId },
      handleStream: async () => {
        await recordApprovalGrant({ ...scope, policy, approvalMeta: { grant: { scope: 'rest_of_turn' } } })
        assert.equal(resolveApprovalGrantSource({ ...scope, policy }), 'turn_grant')
        if (interrupted) throw new Error('fixture interruption')
      }, createDelivery: () => ({ commitFailureTurn: () => {} }) })
    assert.equal(resolveApprovalGrantSource({ ...scope, policy }), '')
  }
})

test('starting a browser recording asks each time, and stopping it asks nothing', async () => {
  const recording = await buildApprovalPolicyForTool({ toolName: 'browser_action', projectFolder: fixture, toolInput: { action: 'start_recording' } })
  assert.equal(recording.approvalClass, 'browser_recording')
  assert.equal(recording.policyDecision, 'prompt')
  assert.deepEqual(resolveApprovalGrantOptions({ ...scope, policy: recording }), { restOfTurn: false, alwaysAllowCommand: false })
  const stopping = await buildApprovalPolicyForTool({ toolName: 'browser_action', projectFolder: fixture, toolInput: { action: 'stop_recording' } })
  assert.equal(stopping.approvalClass, '')
  assert.equal(stopping.policyDecision, 'approve')
})

test('approval judges the input the executor runs: absent optionals sent as null are not arguments', async () => {
  const definition = WEB_AND_COMMAND_TOOLS.find(tool => tool.name === 'browser_action')
  const nulls = Object.fromEntries(Object.keys(definition.parameters.properties).filter(key => key !== 'action').map(key => [key, null]))
  const listed = await buildApprovalPolicyForTool({ toolName: 'browser_action', projectFolder: fixture, toolInput: { ...nulls, action: 'list_tabs' } })
  assert.notEqual(listed.policyDecision, 'deny')
  assert.equal(listed.action, 'list_tabs')
  // A real size is set with set_viewport before the action runs, not refused.
  const sized = await buildApprovalPolicyForTool({ toolName: 'browser_action', projectFolder: fixture, toolInput: { action: 'list_tabs', width: 800 } })
  assert.notEqual(sized.policyDecision, 'deny')
})

test('scripts on a page this computer serves can be allowed for the turn, for that address only', async () => {
  const script = { ...policy, action: 'execute_js', approvalClass: 'browser_private_execute_js', elevated: true }
  const allow = { grant: { scope: 'rest_of_turn' } }
  for (const targetOrigin of ['http://localhost:3000', 'http://127.0.0.1:5180', 'http://[::1]:8080']) {
    clearApprovalTurnGrants(scope.threadId, scope.turnId)
    const own = { ...script, targetOrigin }
    assert.equal(resolveApprovalGrantOptions({ ...scope, policy: own }).restOfTurn, true, targetOrigin)
    // One Allow, or the grant for ordinary actions, covers no further script.
    await recordApprovalGrant({ ...scope, policy: own, approvalMeta: null })
    await recordApprovalGrant({ ...scope, policy: { ...policy, targetOrigin }, approvalMeta: allow })
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: own }), '', targetOrigin)
    assert.equal(await recordApprovalGrant({ ...scope, policy: own, approvalMeta: allow }), 'turn_grant', targetOrigin)
    assert.equal(resolveApprovalGrantSource({ ...scope, policy: own }), 'turn_grant', targetOrigin)
    for (const changed of [{ turnId: 'next-turn' }, { projectFolder: path.join(fixture, 'another') },
      { policy: { ...own, targetOrigin: 'http://localhost:9999' } }, { policy: { ...own, action: 'upload_file' } }]) {
      assert.equal(resolveApprovalGrantSource({ ...scope, policy: own, ...changed }), '', JSON.stringify(changed))
    }
  }
  clearApprovalTurnGrants(scope.threadId, scope.turnId)
  for (const other of [
    { targetOrigin: 'http://192.168.1.20:3000' }, { targetOrigin: 'http://localhost.example.com' },
    { targetOrigin: 'https://example.com', targetClass: 'public_network', approvalClass: 'browser_public_execute_js' },
    { policyDecision: 'deny' },
  ]) assert.equal(resolveApprovalGrantOptions({ ...scope, policy: { ...script, ...other } }).restOfTurn, false, JSON.stringify(other))
})

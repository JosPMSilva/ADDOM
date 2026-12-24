import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { chromium } from 'playwright-core'
import * as binding from '../../src/main/tools/browser-tool-origin-binding.mjs'
import { openBrowserToolPage, closeBrowserTool, registerNativeBrowserHost } from '../../src/main/tools/browser-tool.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'

test('element actions reject a missing or blank selector before approval, even with a query', async () => {
  for (const action of ['click', 'type', 'select_option', 'hover']) for (const selector of [undefined, '  ']) {
    const input = { action, query: 'Learn more', ...(selector === undefined ? {} : { selector }) }
    // Only the open tab tells whether type needs a selector, so its call is refused with the approval.
    if (action === 'type') input.text = 'x'
    else {
      const validation = validateToolInput('browser_action', input)
      assert.equal(validation.success, false, action)
      assert.match(validation.error.message, /selector(?:, or x and y,)? is required/)
    }
    const outcome = await resolveToolApprovalForStep({ tc: { name: 'browser_action' }, toolInput: input,
      loop: {}, settings: { permissionMode: 'ask' }, send: () => {}, persistTimelineEvent: () => {},
      requestApprovalFn: () => assert.fail('Invalid action must not spend an approval') })
    assert.equal(outcome.decision, 'denied')
    assert.match(outcome.approvalPolicy.hints.join(' '), /selector(?:, or x and y,)? is required/)
  }
  assert.equal(validateToolInput('browser_action', { action: 'find_elements', query: 'Learn more' }).success, true)
})

function fixture(snapshot = '- button "Aceptar todas"', tagName = 'BUTTON', attributes = {}) {
  const node = { tagName, getAttribute: name => attributes[name] ?? null }
  let target = node, snapshots = 0, disposed = 0
  const element = { evaluate: async (fn, arg) => fn(node, arg?.node || arg) }
  const locator = { first: () => locator,
    elementHandle: async () => ({ node: target, dispose: async () => { disposed++ } }),
    ariaSnapshot: async () => { snapshots++; return typeof snapshot === 'function' ? snapshot() : snapshot } }
  return { node, element, page: { locator: () => locator },
    replace: () => { target = { ...node } }, snapshots: () => snapshots, disposed: () => disposed }
}

test('approval facts use the selected element accessibility snapshot, including quoted/localized names', async () => {
  for (const [snapshot, name] of [
    ['- button "Aceptar todas"', 'Aceptar todas'],
    ['- \'button "L\'\'option: accepter"\':', "L'option: accepter"],
    ['- button "Choose \\"only necessary\\"" [disabled]', 'Choose "only necessary"'],
  ]) {
    const f = fixture(snapshot)
    assert.deepEqual(await binding.describeBrowserApprovalElement(f.page, f.element, '#btn-1', 50), { role: 'button', name })
    assert.equal(f.disposed(), 2)
  }
})

test('names are bounded and generic parents cannot borrow a descendant accessible name', async () => {
  const f = fixture(`- button ${JSON.stringify('漢'.repeat(200))}`)
  const facts = await binding.describeBrowserApprovalElement(f.page, f.element, '#button', 50)
  assert.equal([...facts.name].length, 80)
  const parent = fixture('- button "A descendant, not the target"', 'DIV')
  assert.equal(await binding.describeBrowserApprovalElement(parent.page, parent.element, '#container', 50), null)
  assert.equal(parent.snapshots(), 0)
})

test('a selector that retargets during metadata capture is refused', async () => {
  const f = fixture(() => { f.replace(); return '- button "Aceptar todas"' })
  await assert.rejects(binding.describeBrowserApprovalElement(f.page, f.element, '#button', 50), /changed|approval/i)
})

test('unavailable accessibility snapshots fall back to selector facts, without guessing a name', async () => {
  const f = fixture(() => { throw new Error('AX unavailable') })
  assert.equal(await binding.describeBrowserApprovalElement(f.page, f.element, '#button', 50), null)
  const policy = await buildApprovalPolicyForTool({ toolName: 'browser_action', toolInput: { action: 'click', query: 'Learn more' } })
  assert.equal(policy.policyDecision, 'deny')
})

test('the actual browser policy carries bounded element facts for all four element actions', async (t) => {
  const f = fixture('- button "Aceptar todas"')
  const document = {}, location = { href: 'about:blank', origin: 'null', protocol: 'about:' }
  const evaluate = (fn, node, arg) => {
    const saved = { document: globalThis.document, location: globalThis.location }
    Object.assign(globalThis, { document, location })
    try { return fn(node, arg?.node || arg) } finally { Object.assign(globalThis, saved) }
  }
  f.node.ownerDocument = document
  f.element.evaluate = async (fn, arg) => evaluate(fn, f.node, arg)
  f.element.dispose = async () => {}
  const root = { ownerDocument: document }
  document.documentElement = root
  const handle = { asElement: () => handle, dispose: async () => {}, waitForSelector: async () => f.element }
  const page = Object.assign(new EventEmitter(), f.page, {
    url: () => 'about:blank', isClosed: () => false, setViewportSize: async () => {},
    evaluateHandle: async (fn, arg) => { evaluate(() => fn(arg)); return handle },
  })
  const context = Object.assign(new EventEmitter(), { pages: () => [page], addInitScript: async () => {} })
  const browser = { contexts: () => [context], isConnected: () => true, close: async () => {} }
  t.mock.method(chromium, 'connectOverCDP', async () => browser)
  t.mock.method(chromium, 'launch', () => assert.fail('This test must never launch a browser'))
  registerNativeBrowserHost(async () => ({ endpoint: 'mock://element-policy', dispose: async () => {} }))
  const options = { threadId: 'element-policy-test' }
  t.after(async () => { await closeBrowserTool(options); registerNativeBrowserHost(null) })
  await openBrowserToolPage(options, { reveal: false })
  for (const action of ['click', 'type', 'select_option', 'hover']) {
    const policy = await buildApprovalPolicyForTool({ ...options, toolName: 'browser_action',
      toolInput: { action, selector: '#btn-1', ...(action === 'type' ? { text: 'Ada' } : {}), ...(action === 'select_option' ? { value: 'a' } : {}) } })
    assert.equal(policy.type, 'browser_action_policy_v1')
    assert.deepEqual(policy.element, { role: 'button', name: 'Aceptar todas' }, action)
  }
})

test('a selector that matches nothing is a plain not-found fact, and library logs never reach the model', async (t) => {
  const ESC = String.fromCharCode(0x1b)
  const callLog = `elementHandle.waitForSelector: Timeout 5000ms exceeded.\nCall log:\n${ESC}[2m  - waiting for locator('#sp-cc-accept-all') to be visible${ESC}[22m`
  let thrown = null
  const document = {}, location = { href: 'about:blank', origin: 'null', protocol: 'about:' }
  const root = { ownerDocument: document }
  document.documentElement = root
  const handle = { asElement: () => handle, dispose: async () => {}, waitForSelector: async () => { if (thrown) throw thrown; return null } }
  const page = Object.assign(new EventEmitter(), {
    url: () => 'about:blank', isClosed: () => false, setViewportSize: async () => {}, locator: () => ({}),
    evaluateHandle: async (fn, arg) => {
      const saved = { document: globalThis.document, location: globalThis.location }
      Object.assign(globalThis, { document, location })
      try { fn(arg) } finally { Object.assign(globalThis, saved) }
      return handle
    },
  })
  const context = Object.assign(new EventEmitter(), { pages: () => [page], addInitScript: async () => {} })
  t.mock.method(chromium, 'connectOverCDP', async () => ({ contexts: () => [context], isConnected: () => true, close: async () => {} }))
  t.mock.method(chromium, 'launch', () => assert.fail('This test must never launch a browser'))
  registerNativeBrowserHost(async () => ({ endpoint: 'mock://element-missing', dispose: async () => {} }))
  const options = { threadId: 'element-missing-test' }
  t.after(async () => { await closeBrowserTool(options); registerNativeBrowserHost(null) })
  await openBrowserToolPage(options, { reveal: false })

  thrown = Object.assign(new Error(callLog), { name: 'TimeoutError' })
  const missing = await buildApprovalPolicyForTool({ ...options, toolName: 'browser_action',
    toolInput: { action: 'click', selector: 'button#sp-cc-accept-all' } })
  assert.equal(missing.policyDecision, 'deny')
  assert.equal(missing.reason, 'browser_element_not_found')
  assert.deepEqual(missing.hints, ['No element matched selector "button#sp-cc-accept-all" within 5 s; nothing was done. '
    + 'Inspect the page or use find_elements to get a current selector.'])
  const result = buildDeniedToolCallResult({ toolName: 'browser_action', denyReason: 'policy_denied', approvalPolicy: missing })
  assert.equal(result.toolErrorCode, 'browser_element_not_found')
  assert.equal(result.result, `Browser element not found: browser_action. This tool call did not run. ${missing.hints[0]}`)
  assert.doesNotMatch(result.result, /policy|Call log/)
  assert.ok(!result.result.includes(ESC))

  thrown = null
  const absent = await buildApprovalPolicyForTool({ ...options, toolName: 'browser_action',
    toolInput: { action: 'click', selector: '#absent' } })
  assert.equal(absent.reason, 'browser_element_not_found')
  assert.match(absent.hints[0], /No element matched selector "#absent"/)

  // A real analysis failure keeps its wording, with only the first plain line of the library message.
  thrown = new Error(`${ESC}[2K${ESC}]8;;https://example.org${String.fromCharCode(7)}Protocol error${ESC}]8;;${String.fromCharCode(7)}\nCall log:\n  - detail`)
  const failed = await buildApprovalPolicyForTool({ ...options, toolName: 'browser_action',
    toolInput: { action: 'click', selector: '#btn' } })
  assert.equal(failed.reason, 'browser_policy_summary_failed')
  assert.deepEqual(failed.hints, ['Failed to analyze browser_action policy. ADDOM blocked this step instead of falling back to a weaker path.', 'Protocol error'])
})

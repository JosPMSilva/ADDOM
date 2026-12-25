import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { runToolCallBatchForRound } from '../../src/main/chat/chat-stream-rounds.mjs'
import { evaluateBrowserNavigationRequestPolicy } from '../../src/main/tools/browser-tool-policy.mjs'
import { buildBrowserActionFailureGuidance } from '../../src/main/tools/browser-tool-failures.mjs'
import { withApprovedBrowserDocument, browserDocumentIdentity, assertBrowserDocumentIdentity } from '../../src/main/tools/browser-tool-origin-binding.mjs'
import { createBrowserDiagnostics } from '../../src/main/tools/browser-tool-diagnostics.mjs'

const origin = 'https://approved.test'
function fixture({ tagName = 'INPUT', changedBefore = false, changeWhileWaiting = false, changeBeforeEvaluation = false, changeBeforeAction = false, changeDuringCapture = false, selectorError = '', selectOptions = [], screenshotDirectory = '', captureFacts = null, ariaSnapshot = '' } = {}) {
  let currentOrigin = changedBefore ? 'https://other.test' : origin
  const calls = { read: 0, click: 0, fill: 0, waits: 0, hover: 0, select: 0, scroll: 0, screenshot: 0, diagnostics: 0, writes: 0 }
  const documentAtCapture = { location: { origin }, querySelectorAll: () => { calls.read += 1; return [] } }
  class FixtureSelect { constructor() { this.options = selectOptions } }
  documentAtCapture.querySelector = (selector) => { calls.read += 1; return selector === '#mode' ? new FixtureSelect() : null }
  Object.defineProperty(documentAtCapture, 'body', { get: () => { calls.read += 1; return { innerText: 'approved text' } } })
  const rootNode = { ownerDocument: documentAtCapture }
  const run = (fn, node, arg) => {
    const saved = { document: globalThis.document, location: globalThis.location, window: globalThis.window, HTMLSelectElement: globalThis.HTMLSelectElement }
    globalThis.document = currentOrigin === origin ? documentAtCapture : { location: { origin: currentOrigin } }
    globalThis.location = { origin: currentOrigin }
    globalThis.window = { location: { href: `${currentOrigin}/page` } }
    globalThis.HTMLSelectElement = FixtureSelect
    try { return fn(node, arg) } finally { globalThis.document = saved.document; globalThis.location = saved.location; globalThis.window = saved.window; globalThis.HTMLSelectElement = saved.HTMLSelectElement }
  }
  const elementNode = { ownerDocument: documentAtCapture, tagName: ariaSnapshot ? 'BUTTON' : tagName,
    getAttribute: () => null, scrollIntoView: () => { calls.scroll += 1 } }
  const element = {
    evaluate: async (fn, arg) => {
      const value = run(fn, elementNode, arg?.node || arg)
      if (changeBeforeAction) currentOrigin = 'https://other.test'
      return value
    },
    evaluateHandle: async () => root, ownerFrame: async () => null,
    click: async () => { if (currentOrigin !== origin) throw new Error('Approved element detached'); calls.click += 1 },
    fill: async () => { if (currentOrigin !== origin) throw new Error('Approved element detached'); calls.fill += 1 },
    hover: async () => { if (currentOrigin !== origin) throw new Error('Approved element detached'); calls.hover += 1 },
    selectOption: async () => { if (currentOrigin !== origin) throw new Error('Approved element detached'); calls.select += 1 },
    innerText: async () => { if (currentOrigin !== origin) throw new Error('Approved element detached'); calls.read += 1; return 'approved text' }, dispose: async () => {},
  }
  const root = {
    evaluate: async (fn, arg) => {
      if (changeBeforeEvaluation) currentOrigin = 'https://other.test'
      if (fn.name === 'readCaptureViewportFacts' && captureFacts) return typeof captureFacts === 'function' ? captureFacts() : captureFacts
      return run(fn, rootNode, arg)
    },
    waitForSelector: async () => {
      calls.waits += 1
      if (changeWhileWaiting) currentOrigin = 'https://other.test'
      if (selectorError) throw new Error(selectorError)
      return element
    },
    dispose: async () => {}, asElement: () => root,
  }
  const page = {
    ...(ariaSnapshot ? { locator: () => {
      const locator = { first: () => locator, elementHandle: async () => ({ node: elementNode, dispose: async () => {} }),
        ariaSnapshot: async () => ariaSnapshot }
      return locator
    } } : {}),
    url: () => `${currentOrigin}/page`,
    evaluateHandle: async (fn, arg) => {
      documentAtCapture.documentElement = rootNode
      run(() => fn(arg), null)
      return root
    },
    evaluate: async () => { calls.read += 1; return { url: `${currentOrigin}/page`, title: 'wrong page', elements: [], metas: {}, found: true, tag: 'select', options: [] } },
    click: async () => { calls.click += 1 }, fill: async () => { calls.fill += 1 },
    hover: async () => { calls.hover += 1 }, waitForFunction: async () => ({ jsonValue: async () => 'ready' }), waitForSelector: async () => { calls.waits += 1; return element },
    screenshot: async () => { calls.screenshot += 1; if (changeDuringCapture) currentOrigin = 'https://other.test'; return Buffer.from('image') },
    innerText: async () => { calls.read += 1; return 'wrong page' },
    textContent: async () => { calls.read += 1; return 'wrong page' },
  }
  const diagnostics = createBrowserDiagnostics()
  const session = { page }
  Object.defineProperty(session, 'diagnostics', { get: () => { calls.diagnostics += 1; return diagnostics } })
  const handlers = createBrowserActionHandlers({
    clipText: String, constants: { ELEMENT_TIMEOUT_MS: 50, MAX_TEXT_CHARS: 1000 },
    ensureSessionPage: async () => session, getExistingSession: async () => session, refreshSessionTarget: async () => {},
    getScreenshotDir: () => screenshotDirectory, ensureDirectory: async () => {
      calls.writes += 1
      if (screenshotDirectory) return screenshotDirectory
      throw new Error('Unexpected screenshot save')
    },
  })
  const options = (action) => ({ browserActionApproval: { action, targetOrigin: origin } })
  return { handlers, calls, options, page }
}

test('a changed accessible name is refused before the approved click; matching facts still run', async () => {
  for (const name of ['Necessary only', 'Accept all']) {
    const f = fixture({ ariaSnapshot: `- button ${JSON.stringify(name)}` })
    const options = { browserActionApproval: { action: 'click', targetOrigin: origin,
      element: { role: 'button', name: 'Necessary only' } } }
    if (name === 'Necessary only') await f.handlers.click('', { selector: '#button' }, options)
    else await assert.rejects(f.handlers.click('', { selector: '#button' }, options), /role or name changed/)
    assert.equal(f.calls.click, name === 'Necessary only' ? 1 : 0)
  }
})

const moreOrdinaryActions = ['find_elements', 'list_options', 'console_messages', 'network_errors', 'screenshot',
  'scroll', 'wait_for', 'get_page_info', 'select_option', 'hover', 'accessibility_tree']
for (const action of moreOrdinaryActions) {
  test(`${action} refuses a changed origin before ordinary-action access`, async () => {
    const f = fixture({ changedBefore: true })
    await assert.rejects(() => f.handlers[action]('', { query: 'target', selector: '#mode', value: 'safe' }, f.options(action)), /origin|approval/i)
    assert.equal(f.calls.read + f.calls.hover + f.calls.select + f.calls.screenshot + f.calls.diagnostics + f.calls.writes, 0)
  })
}

for (const action of ['wait_for', 'select_option', 'hover', 'scroll']) {
  test(`${action} cannot retarget a selector wait to a replacement document`, async () => {
    const f = fixture({ changeWhileWaiting: true })
    await assert.rejects(() => f.handlers[action]('', { selector: '#target', value: 'safe' }, f.options(action)), /origin|approval/i)
    // wait_for also looks for an option of a closed list, which never counts as visible.
    assert.equal(f.calls.waits, action === 'wait_for' ? 2 : 1)
    assert.equal(f.calls.read + f.calls.hover + f.calls.select + f.calls.scroll, 0)
  })
}

test('screenshot discards an image captured during navigation before saving or returning it', async () => {
  const f = fixture({ changeDuringCapture: true })
  await assert.rejects(() => f.handlers.screenshot('', {}, f.options('screenshot')), /document|origin|approval/i)
  assert.equal(f.calls.screenshot, 1)
  assert.equal(f.calls.writes, 0)
})

for (const action of moreOrdinaryActions.filter((action) => action !== 'screenshot')) {
  test(`${action} still succeeds with its approved origin`, async () => {
    const f = fixture({ selectOptions: [{ value: 'safe', label: 'Safe mode' }] })
    assert.equal(typeof await f.handlers[action]('', { query: 'target', selector: '#mode', value: 'safe' }, f.options(action)), 'string')
    if (['scroll', 'wait_for', 'select_option', 'hover'].includes(action)) assert.equal(f.calls.waits, action === 'wait_for' ? 2 : 1)
    if (['console_messages', 'network_errors'].includes(action)) assert.ok(f.calls.diagnostics > 0)
  })
}

for (const action of ['find_elements', 'list_options', 'get_page_info', 'accessibility_tree']) {
  test(`${action} refuses DOM evaluation in a replacement document`, async () => {
    const f = fixture({ changeBeforeEvaluation: true })
    await assert.rejects(() => f.handlers[action]('', { query: 'target', selector: '#mode' }, f.options(action)), /document|origin|approval/i)
    assert.equal(f.calls.read, 0)
  })
}

test('an approved screenshot is saved only after document revalidation', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-bound-screenshot-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const f = fixture({ screenshotDirectory: directory })
  const screenshot = await f.handlers.screenshot('', {}, f.options('screenshot'))
  assert.equal(screenshot.toolResultMedia.data, Buffer.from('image').toString('base64'))
  assert.equal(fs.readFileSync(screenshot.filepath).toString(), 'image')
  assert.equal(f.calls.screenshot, 1)
  assert.equal(f.calls.writes, 1)
})

test('the screenshot returns bounded facts from the bound document around capture, and detects change', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-capture-facts-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const facts = { text: 'Cookie choices', textTruncated: false, overlays: [{ role: 'dialog', label: 'Cookies', viewportPercent: 50 }],
    overlayCoveragePercent: 50, overlaySampleCoveragePercent: 60, overlaySampleCount: 25,
    viewport: { width: 1000, height: 800 } }
  const f = fixture({ screenshotDirectory: directory, captureFacts: facts })
  const shot = await f.handlers.screenshot('', {}, f.options('screenshot'))
  assert.equal(shot.captureFacts.stability, 'stable_around_capture')
  assert.deepEqual(shot.captureFacts.overlays, facts.overlays)
  assert.match(shot.result, /Visible in this capture.*Cookie choices/s)
  assert.match(shot.result, /50%/)
  assert.match(shot.result, /Overlay candidates cover about 60%/)
  assert.ok(shot.result.indexOf('Overlay candidates cover') < shot.result.indexOf('Visible in this capture'))
  let reads = 0
  const changing = fixture({ screenshotDirectory: directory, captureFacts: () => ({ ...facts, text: String(++reads) }) })
  const changed = await changing.handlers.screenshot('', {}, changing.options('screenshot'))
  assert.equal(changed.captureFacts.stability, 'changed_during_capture')
  assert.equal(changed.captureFacts.text, '')
  assert.match(changed.result, /changed during capture/)
})

for (const action of ['inspect', 'read_text', 'click', 'type']) {
  test(`${action} refuses origin drift before accessing the page`, async () => {
    const f = fixture({ changedBefore: true })
    await assert.rejects(() => f.handlers[action]('', { selector: '#target', text: 'secret' }, f.options(action)), /origin|approval|approved/i)
    assert.equal(f.calls.read + f.calls.click + f.calls.fill, 0)
  })
}

for (const action of ['read_text', 'click', 'type']) {
  test(`${action} refuses navigation while waiting for an element in the approved document`, async () => {
    const f = fixture({ changeWhileWaiting: true })
    await assert.rejects(() => f.handlers[action]('', { selector: '#target', text: 'secret' }, f.options(action)), /origin|approval|approved/i)
    assert.equal(f.calls.waits, 1)
    assert.equal(f.calls.read + f.calls.click + f.calls.fill, 0)
  })
}

for (const action of ['read_text', 'click', 'type']) {
  test(`${action} uses its bound element when navigation follows the final check`, async () => {
    const f = fixture({ changeBeforeAction: true, ...(action === 'read_text' ? { tagName: 'P' } : {}) })
    await assert.rejects(() => f.handlers[action]('', { selector: '#target', text: 'secret' }, f.options(action)), /detached|document|origin|approval/i)
    assert.equal(f.calls.read + f.calls.click + f.calls.fill, 0)
  })
}

test('reading a field never reads a replacement document', async () => {
  const f = fixture({ changeBeforeAction: true })
  await assert.rejects(() => f.handlers.read_text('', { selector: '#target' }, f.options('read_text')), /document|origin|approval/i)
  assert.equal(f.calls.read, 0)
})

test('whole-page read cannot access a replacement document', async () => {
  const f = fixture({ changeBeforeEvaluation: true })
  await assert.rejects(() => f.handlers.read_text('', {}, f.options('read_text')), /document|origin|approval/i)
  assert.equal(f.calls.read, 0)
})

test('inspection cannot read a replacement document after its origin check', async () => {
  const f = fixture({ changeBeforeEvaluation: true })
  await assert.rejects(() => f.handlers.inspect('', {}, f.options('inspect')), /document|origin|approval|approved/i)
  assert.equal(f.calls.read, 0)
})

test('approved inspection reads its captured document successfully', async () => {
  const f = fixture()
  assert.match(await f.handlers.inspect('', {}, f.options('inspect')), /Browser inspection/)
  assert.equal(f.calls.read, 1)
})

for (const action of ['click', 'type']) {
  test(`${action} preserves selector diagnostics in the approved document and skips them after drift`, async () => {
    const same = fixture({ selectorError: 'Timeout 50ms exceeded while waiting for selector to be visible' })
    await assert.rejects(() => same.handlers[action]('', { selector: '#target' }, same.options(action)), /Browser action guidance/)
    assert.equal(same.calls.read, 1)
    const moved = fixture({ selectorError: 'Timeout 50ms exceeded while waiting for selector to be visible', changeWhileWaiting: true })
    await assert.rejects(() => moved.handlers[action]('', { selector: '#target' }, moved.options(action)), /Browser action guidance/)
    assert.equal(moved.calls.read, 0)
  })
}

test('approved option diagnostics keep selector arguments and never read a replacement document', async () => {
  for (const changed of [false, true]) {
    const f = fixture({ changeBeforeEvaluation: changed, selectOptions: [
      { value: 'safe', label: 'Safe mode', selected: true }, { value: 'fast', label: 'Fast mode', disabled: true },
    ] })
    const approved = { action: 'select_option', targetOrigin: origin }
    const guidance = await buildBrowserActionFailureGuidance({ action: 'select_option', input: { selector: '#mode', value: 'missing' },
      error: new Error('did not find some options'), page: {
        evaluate: (fn, arg) => withApprovedBrowserDocument(f.page, approved, 'select_option', (root) => root.evaluate(fn, arg)),
      } })
    assert.match(guidance, /Browser action guidance/)
    if (changed) {
      assert.doesNotMatch(guidance, /Available options/)
      assert.equal(f.calls.read, 0)
    } else {
      assert.match(guidance, /Available options: "safe" \(Safe mode selected\).*"fast" \(Fast mode disabled\)/)
      assert.equal(f.calls.read, 1)
    }
  }
})

for (const action of ['read_text', 'click', 'type']) {
  test(`${action} keeps element waits and succeeds in its approved document`, async () => {
    const f = fixture(action === 'read_text' ? { tagName: 'P' } : {})
    await f.handlers[action]('', { selector: '#target', text: 'hello' }, f.options(action))
    assert.equal(f.calls.waits, 1)
    // Click/type additionally read the resulting URL/title once, after the bound action.
    assert.equal(f.calls.read + f.calls.click + f.calls.fill, action === 'read_text' ? 1 : 2)
  })
}

test('approved execution forwards authoritative browser origin independently of model fields', async () => {
  const approval = { type: 'browser_action_policy_v1', action: 'type', targetOrigin: origin }
  const result = await executeApprovedToolStep({ tc: { name: 'browser_action' },
    toolInput: { action: 'type', selector: '#target', text: 'hello' }, browserActionApproval: approval,
    loop: { abortController: new AbortController() }, helpers: {
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: async (_root, _name, _input, options) => {
        assert.equal(options.browserActionApproval, approval)
        return { result: 'typed' }
      }, resolveToolWriteArtifactMeta: async () => null, isAbortError: () => false,
    } })
  assert.equal(result.isError, false)
})

test('root tool batch forwards the approval policy, without taking origin from model input', async () => {
  const approval = { type: 'browser_action_policy_v1', action: 'type', targetOrigin: origin }
  let executed = false
  await runToolCallBatchForRound({ toolCalls: [{ name: 'browser_action', input: { action: 'type', selector: '#target', text: 'hello' } }],
    loop: { abortController: new AbortController() }, errorDiagnostics: {}, helpers: {
      toToolEventInput: (_name, input) => input, shouldBlockEditFileWithoutInspection: () => ({ blocked: false }),
      resolveToolApprovalForStep: async () => ({ decision: 'approved', approvalPolicy: approval }),
      runDelegationToolCall: async () => ({ handled: false }),
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: async (_root, _name, _input, options) => { assert.equal(options.browserActionApproval, approval); executed = true; return { result: 'typed' } },
      resolveToolWriteArtifactMeta: async () => null, isAbortError: () => false,
      recordToolStepOutcome: () => {}, recordInspectedPathForTurn: () => {},
      extractPrefixedMetaFromResultText: () => '', bumpRuntimeCount: () => {},
    } })
  assert.equal(executed, true)
})

test('approved navigation rejects an origin different from its receipt before loading', async () => {
  let navigations = 0
  const handlers = createBrowserActionHandlers({
    constants: {}, assertBrowserRuntimeAllowed: async () => ({ targetOrigin: 'https://other.test' }),
    ensureSessionPage: async () => ({ page: { goto: async () => { navigations += 1 }, url: () => 'https://other.test/', title: async () => '' } }),
    buildBrowserNavigationPolicy: () => ({}), withSessionNavigationPolicy: async (_session, _policy, run) => run(),
    refreshSessionTarget: async () => {}, evaluateBrowserNavigationRequestPolicy: async () => ({ allowed: true }),
  })
  await assert.rejects(() => handlers.navigate('', { url: 'https://other.test/' }, {
    browserActionApproval: { action: 'navigate', targetOrigin: origin },
  }), /origin|approval/i)
  assert.equal(navigations, 0)
})

test('origin-bound public navigation blocks redirects before the request proceeds', async () => {
  const policy = { targetClass: 'public_network', targetOrigin: 'https://93.184.216.34',
    normalizedTargetOrigin: 'https://93.184.216.34', enforceOrigin: true }
  assert.equal((await evaluateBrowserNavigationRequestPolicy(policy, 'https://93.184.216.34/page')).allowed, true)
  const drifted = await evaluateBrowserNavigationRequestPolicy(policy, 'https://1.1.1.1/page')
  assert.equal(drifted.allowed, false)
  assert.match(drifted.message, /origin/)
  // Existing internal navigation without an authoritative receipt retains its prior policy.
  assert.equal((await evaluateBrowserNavigationRequestPolicy({ ...policy, enforceOrigin: false }, 'https://1.1.1.1/page')).allowed, true)
})

function identityPage(url) {
  const page = {
    url: () => page.currentUrl,
    currentUrl: url,
    timeOrigin: 1000,
    evaluate: async () => page.timeOrigin,
    evaluateHandle: async () => ({ asElement: () => ({}), dispose: async () => {} }),
  }
  return page
}

test('an approval for one tab is refused on another tab of the same origin', async () => {
  const first = identityPage('https://approved.test/a')
  const second = identityPage('https://approved.test/a')
  const approval = { action: 'read_text', targetOrigin: origin, documentIdentity: await browserDocumentIdentity(first) }
  await withApprovedBrowserDocument(first, approval, 'read_text', async () => 'ok')
  await assert.rejects(
    () => withApprovedBrowserDocument(second, approval, 'read_text', async () => 'wrong tab'),
    /approved browser tab is no longer the active tab/,
  )
})

test('an approval is refused after a same-origin navigation', async () => {
  const page = identityPage('https://approved.test/a')
  const approval = { action: 'read_text', targetOrigin: origin, documentIdentity: await browserDocumentIdentity(page) }
  page.currentUrl = 'https://approved.test/b'
  page.timeOrigin = 2000
  await assert.rejects(
    () => withApprovedBrowserDocument(page, approval, 'read_text', async () => 'moved'),
    /approved browser page changed/,
  )
})


test('a hash, query or replaceState change in the same document does not make the approval stale', async () => {
  const page = identityPage('https://approved.test/a')
  const approval = { action: 'read_text', targetOrigin: origin, documentIdentity: await browserDocumentIdentity(page) }
  page.currentUrl = 'https://approved.test/a?t=5#section-2'
  assert.equal(await withApprovedBrowserDocument(page, approval, 'read_text', async () => 'ok'), 'ok')
})

test('an upload or script receipt is refused on another tab or a replaced document', async () => {
  const first = identityPage('https://approved.test/a')
  const second = identityPage('https://approved.test/a')
  const identity = await browserDocumentIdentity(first)
  await assertBrowserDocumentIdentity(first, identity)
  await assert.rejects(() => assertBrowserDocumentIdentity(second, identity), /no longer the active tab/)
  first.timeOrigin = 3000
  await assert.rejects(() => assertBrowserDocumentIdentity(first, identity), /page changed after approval/)
  await assertBrowserDocumentIdentity(first, null)
})

test('an identity probe on a page busy with script does not hold the approval', async () => {
  const page = identityPage('https://approved.test/a')
  page.evaluate = () => new Promise(() => {})
  const started = Date.now()
  const identity = await browserDocumentIdentity(page)
  assert.equal(identity.documentTimeOrigin, null)
  assert.ok(Date.now() - started < 3000)
})

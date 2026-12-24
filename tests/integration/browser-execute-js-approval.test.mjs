import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { chromium } from 'playwright-core'
import { browserDocumentIdentity } from '../../src/main/tools/browser-tool-origin-binding.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

function fixture({ driftBefore = false, driftAfterCapture = false } = {}) {
  const approved = 'https://approved.example'
  let current = driftBefore ? 'https://replacement.example' : approved
  const capturedDocument = {}
  const node = { ownerDocument: capturedDocument }
  const evaluate = async (fn, arg, handle = false) => {
    const saved = { document: globalThis.document, location: globalThis.location }
    globalThis.document = current === approved ? capturedDocument : {}
    globalThis.location = { href: `${current}/`, origin: current }
    try { return await (handle ? fn(node, arg) : fn(arg)) } finally { Object.assign(globalThis, saved) }
  }
  const root = { asElement: () => root, dispose: async () => {},
    evaluate: (fn, arg) => evaluate(fn, arg, true) }
  capturedDocument.documentElement = node
  const page = {
    url: () => `${current}/`, evaluate: (fn, arg) => evaluate(fn, arg),
    evaluateHandle: async (fn, arg) => {
      await evaluate(fn, arg)
      if (driftAfterCapture) current = 'https://replacement.example'
      return root
    },
  }
  const handlers = createBrowserActionHandlers({ constants: { JS_EXECUTION_TIMEOUT_MS: 100 },
    assertBrowserRuntimeAllowed: async () => ({}), ensureSessionPage: async () => ({ page }) })
  return async () => handlers.execute_js('', { code: 'globalThis.__approvalEffect += 1; return 7' },
    { browserActionApproval: { action: 'execute_js', targetOrigin: approved, documentIdentity: await browserDocumentIdentity(page) } })
}

for (const scenario of ['driftBefore', 'driftAfterCapture']) {
  test(`execute_js refuses ${scenario} without executing the approved script in a replacement document`, async () => {
    globalThis.__approvalEffect = 0
    try {
      await assert.rejects(fixture({ [scenario]: true }), /origin|document/i)
      assert.equal(globalThis.__approvalEffect, 0)
    } finally { delete globalThis.__approvalEffect }
  })
}

test('execute_js evaluates once in its approved document', async () => {
  globalThis.__approvalEffect = 0
  try { assert.equal(await fixture()(), '7'); assert.equal(globalThis.__approvalEffect, 1) }
  finally { delete globalThis.__approvalEffect }
})

test('real Chromium executes approved JavaScript in its captured document and refuses another origin', { timeout: 30_000 }, async (t) => {
  const executablePath = testChromiumPath
  if (!executablePath) return t.skip(testChromiumSkip)
  const server = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end('<title>Approved fixture</title>')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }))
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const origin = `http://127.0.0.1:${server.address().port}`
  await page.goto(origin)
  const handlers = createBrowserActionHandlers({ constants: { JS_EXECUTION_TIMEOUT_MS: 1000 },
    assertBrowserRuntimeAllowed: async () => ({}), ensureSessionPage: async () => ({ page }) })
  const options = { browserActionApproval: { action: 'execute_js', targetOrigin: origin, documentIdentity: await browserDocumentIdentity(page) } }
  assert.equal(await handlers.execute_js('', { code: 'document.title' }, options), 'Approved fixture')
  assert.equal(await handlers.execute_js('', { code: 'await Promise.resolve(document.title)' }, options), 'Approved fixture')
  assert.equal(await handlers.execute_js('', { code: 'window.calls = (window.calls || 0) + 1; return window.calls' }, options), '1')
  await assert.rejects(() => handlers.execute_js('', { code: 'window.calls += 1; JSON.parse("{")' }, options), /JSON|SyntaxError/)
  assert.equal(await page.evaluate(() => window.calls), 2, 'a page-side SyntaxError never repeats execution')
  const timeoutHandlers = createBrowserActionHandlers({ constants: { JS_EXECUTION_TIMEOUT_MS: 20 },
    assertBrowserRuntimeAllowed: async () => ({}), ensureSessionPage: async () => ({ page }) })
  await assert.rejects(() => timeoutHandlers.execute_js('', {
    code: 'window.delayedCalls = 0; await new Promise(resolve => setTimeout(() => { window.delayedCalls += 1; resolve() }, 100)); return window.delayedCalls',
  }, options), error => error.code === 'browser_execution_uncertain' && /outcome is unknown/i.test(error.message))
  await page.waitForFunction(() => window.delayedCalls === 1)
  assert.equal(await page.evaluate(() => window.delayedCalls), 1)
  await assert.rejects(() => handlers.execute_js('', { code: 'document.title = "wrong"' },
    { browserActionApproval: { action: 'execute_js', targetOrigin: 'https://other.example', documentIdentity: options.browserActionApproval.documentIdentity } }), /origin/i)
  assert.equal(await page.title(), 'Approved fixture')
})

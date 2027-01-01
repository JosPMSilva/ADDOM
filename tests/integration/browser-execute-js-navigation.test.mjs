import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { chromium } from 'playwright-core'
import { browserDocumentIdentity } from '../../src/main/tools/browser-tool-origin-binding.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

test('a script that reloads or leaves the page reports the navigation instead of failing', { timeout: 30_000 }, async (t) => {
  const executablePath = testChromiumPath
  if (!executablePath) return t.skip(testChromiumSkip)
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(request.url.startsWith('/next') ? '<title>Next page</title>' : '<title>Start page</title>')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }))
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const origin = `http://127.0.0.1:${server.address().port}`
  await page.goto(origin)
  const handlers = createBrowserActionHandlers({ constants: { JS_EXECUTION_TIMEOUT_MS: 5000 },
    assertBrowserRuntimeAllowed: async () => ({}), ensureSessionPage: async () => ({ page }) })
  // Each call is approved for the document that is open at that moment.
  const approve = async () => ({ browserActionApproval: { action: 'execute_js', targetOrigin: origin, documentIdentity: await browserDocumentIdentity(page) } })

  const reloaded = await handlers.execute_js('', {
    code: 'setTimeout(() => location.reload(), 0); await new Promise(resolve => setTimeout(resolve, 3000)); return "never"',
  }, await approve())
  assert.match(reloaded, new RegExp(`^The page navigated to ${origin}/ while the script ran`))
  assert.doesNotMatch(reloaded, /never/)
  await page.waitForLoadState()

  const followed = await handlers.execute_js('', {
    code: 'setTimeout(() => { location.href = "/next" }, 0); await new Promise(resolve => setTimeout(resolve, 3000))',
  }, await approve())
  assert.match(followed, new RegExp(`navigated to ${origin}/next `))
  assert.match(followed, /Inspect the page before the next step\./)
  await page.waitForLoadState()
  assert.equal(await page.title(), 'Next page')

  // Changing only the address keeps the page, so the value stands alone and an error stays an error.
  assert.equal(await handlers.execute_js('', { code: "history.pushState({}, '', '/next#here'); document.title" }, await approve()), 'Next page')
  const pushed = await approve()
  await assert.rejects(() => handlers.execute_js('', { code: "location.hash = 'there'; throw new Error('after the hash')" }, pushed), /after the hash/)

  // Ordinary script errors still fail, without a navigation note.
  const failingOptions = await approve()
  await assert.rejects(() => handlers.execute_js('', { code: 'throw new Error("boom")' }, failingOptions), (error) => {
    assert.match(error.message, /boom/)
    assert.doesNotMatch(error.message, /navigated/)
    return true
  })
})

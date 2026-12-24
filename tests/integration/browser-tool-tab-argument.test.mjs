import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as browser from '../../src/main/tools/browser-tool.mjs'
import { tabIdOf } from '../../src/main/tools/browser-tool-tabs.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-tab-arg-'))
const root = path.join(scratch, 'project')
fs.mkdirSync(root)
fs.writeFileSync(path.join(root, 'a.html'), '<title>Mock A</title><p id="mark">first tab</p>')
const options = { threadId: 'tab-argument', turnId: 'turn', userDataPath: path.join(scratch, 'browser') }
test.after(async () => { await browser.closeAllBrowserTools() })

test('an action given a tab acts on that tab, names it, and approval checks that tab\'s page', async () => {
  await browser.browserAction(root, { action: 'launch', headless: true }, options)
  await browser.browserAction(root, { action: 'open_file', path: 'a.html' }, options)
  await browser.browserAction(root, { action: 'new_tab' }, options)
  const session = browser.getBrowserToolSession(options)
  assert.equal(tabIdOf(session.page), 2)

  // Approval reads the target tab's address and finds the element there, not in the blank tab in use.
  const inUse = await browser.resolveBrowserActionApprovalContext({ action: 'read_text' }, options)
  const target = await browser.resolveBrowserActionApprovalContext({ action: 'click', selector: '#mark', tab: 1 }, options)
  assert.equal(inUse.targetOrigin, 'about:blank')
  assert.notEqual(target.targetOrigin, 'about:blank')
  await assert.rejects(browser.resolveBrowserActionApprovalContext({ action: 'click', selector: '#mark', tab: 9 }, options), /no tab 9/)

  const read = await browser.browserAction(root, { action: 'read_text', tab: 1 }, options)
  assert.match(read, /^Switched to tab 1\.\nRead from tab 1: /)
  assert.match(read, /first tab/)
  assert.equal(tabIdOf(session.page), 1)

  // Already in use: nothing to switch, and the result says nothing extra.
  const again = await browser.browserAction(root, { action: 'execute_js', code: 'document.title', tab: 1 }, options)
  assert.doesNotMatch(again, /Switched to tab/)

  await browser.browserAction(root, { action: 'switch_tab', tab: 2 }, options)
  const ran = await browser.browserAction(root, { action: 'execute_js', code: 'document.title', tab: 1 }, options)
  assert.match(ran, /^Switched to tab 1\./)
  assert.match(ran, /Mock A/)
})

test('a tab given to a browser-wide action is not used, and a size given to a page action is set first; each result says so', async () => {
  for (const action of ['list_tabs', 'set_viewport']) {
    const result = await browser.browserAction(root, { action, tab: 1, ...(action === 'set_viewport' ? { preset: 'desktop' } : {}) }, options)
    assert.match(result, new RegExp(`^Tab 1 not used: ${action} acts on the whole browser\\.\\n`))
  }
  const context = await browser.resolveBrowserActionApprovalContext({ action: 'set_viewport', tab: 1, preset: 'phone' }, options)
  assert.equal(context.action, 'set_viewport', 'approval judges the input the executor runs')
  const opened = await browser.browserAction(root, { action: 'open_file', path: 'a.html', width: 1280, height: 900 }, options)
  assert.match(opened, /^Viewport set to 1280x900\. The browser panel/)
  const session = browser.getBrowserToolSession(options)
  assert.deepEqual(session.page.viewportSize(), { width: 1280, height: 900 })
  const set = await browser.browserAction(root, { action: 'set_viewport', preset: 'phone' }, options)
  assert.match(set, /^Viewport set to 390x844/)
})

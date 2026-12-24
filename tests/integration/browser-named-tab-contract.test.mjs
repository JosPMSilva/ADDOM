import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { withNamedTab } from '../../src/main/tools/browser-tab-actions.mjs'
import { addSessionTab, tabIdOf } from '../../src/main/tools/browser-tool-tabs.mjs'
import { resolveBrowserActionApprovalContext } from '../../src/main/tools/browser-tool.mjs'

test('every page action names the explicit tab even when it is already active', async () => {
  const page = new EventEmitter()
  page.isClosed = () => false
  page.url = () => 'about:blank'
  const session = { page, tabs: [], viewport: {} }
  addSessionTab(session, page)
  const run = withNamedTab(async () => 'result', { getExistingSession: () => session, sessionWithSavedTabs: () => null, restoredTabHint: () => '' })
  for (const action of ['navigate', 'screenshot', 'inspect', 'find_elements', 'list_options', 'console_messages', 'network_errors',
    'execute_js', 'click', 'type', 'upload_file', 'read_text', 'scroll', 'wait_for', 'get_page_info', 'select_option', 'hover', 'accessibility_tree', 'open_file']) {
    const result = await run('.', { action, tab: tabIdOf(page) })
    assert.match(result, /Target tab 1\./, action)
  }
})

test('size arguments on another action are not refused: approval judges the action itself', async () => {
  for (const size of [{ width: 390 }, { height: 844 }, { preset: 'phone' }]) {
    const context = await resolveBrowserActionApprovalContext({ action: 'navigate', url: 'http://127.0.0.1/', ...size })
    assert.equal(context.action, 'navigate')
    assert.equal(context.targetOrigin, 'http://127.0.0.1')
  }
})

test('upload_file and execute_js naming another tab run with that tab in use, so their approval identity is checked against it', async () => {
  const makePage = (url) => {
    const page = new EventEmitter()
    page.isClosed = () => false
    page.url = () => url
    page.bringToFront = async () => {}
    return page
  }
  const first = makePage('about:blank')
  const second = makePage('about:blank')
  const session = { page: first, tabs: [], viewport: {} }
  addSessionTab(session, first)
  addSessionTab(session, second)
  const seen = []
  const run = withNamedTab(async (_root, input) => { seen.push([input.action, session.page]); return 'ok' },
    { getExistingSession: () => session, sessionWithSavedTabs: () => null, restoredTabHint: () => '' })
  for (const action of ['upload_file', 'execute_js']) {
    session.page = first
    await run('.', { action, tab: tabIdOf(second) })
  }
  assert.deepEqual(seen.map(([action, page]) => [action, page === second]), [['upload_file', true], ['execute_js', true]])
})

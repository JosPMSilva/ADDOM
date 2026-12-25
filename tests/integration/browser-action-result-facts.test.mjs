import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'

function fixture({ action = 'click', name = 'Alternate edition', role = 'link', folder = '', unavailable = false, changeDuringCapture = false } = {}) {
  const doc = { location: { href: 'https://example.com/start', origin: 'https://example.com', protocol: 'https:' }, title: 'Search' }
  const node = { ownerDocument: doc, tagName: role === 'link' ? 'A' : 'SELECT', getAttribute: key => key === 'role' ? role : null }
  const run = (fn, ...args) => {
    const saved = { document: globalThis.document, location: globalThis.location }
    Object.assign(globalThis, { document: doc, location: doc.location })
    try { return fn(...args) } finally { Object.assign(globalThis, saved) }
  }
  let actions = 0, metadataReads = 0
  const interact = async () => { actions++; doc.location.href = 'https://example.com/alternate-edition'; doc.title = 'Alternate edition product' }
  const element = { node, evaluate: async (fn, arg) => run(fn, node, arg?.node || arg), dispose: async () => {},
    ownerFrame: async () => null, click: interact, fill: interact, selectOption: interact }
  const root = { ownerDocument: doc }
  doc.documentElement = root
  const facts = () => ({ text: 'Product', overlays: [], viewport: { width: 1000, height: 800 },
    page: { url: doc.location.href, title: doc.title } })
  const handle = { asElement: () => handle, dispose: async () => {}, waitForSelector: async () => element,
    evaluate: async (fn, arg) => fn.name === 'readCaptureViewportFacts' ? facts() : run(fn, root, arg) }
  const locator = { first: () => locator, elementHandle: async () => element,
    ariaSnapshot: async () => `- ${role} ${JSON.stringify(name)}` }
  const page = { url: () => doc.location.href, isClosed: () => false, locator: () => locator,
    evaluateHandle: async (fn, arg) => { run(fn, arg); return handle },
    evaluate: async (fn, arg) => { metadataReads++; if (unavailable) throw new Error('Metadata unavailable'); return run(fn, arg) },
    screenshot: async () => { if (changeDuringCapture) doc.title = 'Changed during capture'; return Buffer.from('image') },
    waitForFunction: async () => ({ jsonValue: async () => 'ready' }), click: interact, fill: interact }
  const session = { page }
  const handlers = createBrowserActionHandlers({ clipText: String,
    constants: { ELEMENT_TIMEOUT_MS: 50, VIEWPORT_WIDTH: 1000, VIEWPORT_HEIGHT: 800, SCREENSHOT_JPEG_QUALITY: 80 },
    ensureSessionPage: async () => session, refreshSessionTarget: async () => {},
    getScreenshotDir: () => folder, ensureDirectory: async () => folder })
  const label = [...name].length > 80 ? `${[...name].slice(0, 79).join('')}…` : name
  return { handlers, doc, page, session, actions: () => actions, metadataReads: () => metadataReads,
    options: { browserActionApproval: { action, targetOrigin: 'https://example.com', element: { role, name: label } } } }
}

for (const action of ['click', 'type', 'select_option']) {
  test(`${action} returns its approved element name and the resulting page identity`, async () => {
    const role = action === 'click' ? 'link' : 'combobox'
    const f = fixture({ action, role, name: 'Alternate edition' })
    const result = await f.handlers[action]('', { selector: '#opaque', text: 'A query', value: 'alternate' }, f.options)
    assert.match(result, new RegExp(`${role} "Alternate edition"`))
    assert.match(result, /Page now: https:\/\/example.com\/alternate-edition.*Alternate edition product/)
    assert.equal(f.actions(), 1)
    assert.equal(f.metadataReads(), 1, 'one atomic read, no polling or independent URL/title calls')
    assert.doesNotMatch(result, /Page now: https:\/\/example.com\/start/)
  })
}

test('page metadata failure does not turn a completed action into a failure or retry it', async () => {
  const f = fixture({ unavailable: true })
  const result = await f.handlers.click('', { selector: '#opaque' }, f.options)
  assert.match(result, /Clicked link "Alternate edition"/)
  assert.match(result, /page.*unavailable/i)
  assert.equal(f.actions(), 1)
})

test('element names and page metadata are bounded and selector fallback still works', async () => {
  const f = fixture({ name: '漢'.repeat(200) })
  f.page.evaluate = async () => ({ url: `https://example.com/${'x'.repeat(10_000)}`, title: 'Title '.repeat(10_000) })
  const result = await f.handlers.click('', { selector: '#opaque' }, f.options)
  assert.ok(result.length < 2800)
  assert.ok(result.includes(`${'漢'.repeat(79)}…`))
  const fallback = fixture()
  assert.match(await fallback.handlers.click('', { selector: '#opaque' }, {}), /Clicked element: #opaque/)
})

test('an action reports the adopted popup page rather than the old source page', async () => {
  const f = fixture()
  f.session.page = f.page
  const click = async () => {
    f.session.page = { evaluate: async () => ({ url: 'https://example.com/popup', title: 'New tab' }) }
  }
  // The exact approved element is used; only the session's active page changes.
  const locator = f.page.locator('#opaque')
  const handle = await locator.elementHandle()
  handle.click = click
  const result = await f.handlers.click('', { selector: '#opaque' }, f.options)
  assert.match(result, /Page now: https:\/\/example.com\/popup.*New tab/)
})

test('screenshots carry URL/title from the capture bracket and omit them if they change', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shot-page-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const f = fixture({ action: 'screenshot', folder })
  delete f.options.browserActionApproval.element
  const shot = await f.handlers.screenshot('', {}, f.options)
  assert.deepEqual(shot.page, { url: 'https://example.com/start', title: 'Search' })
  assert.match(shot.result, /Page in capture: https:\/\/example.com\/start.*Search/)
  const changing = fixture({ action: 'screenshot', folder, changeDuringCapture: true })
  delete changing.options.browserActionApproval.element
  const changed = await changing.handlers.screenshot('', {}, changing.options)
  assert.equal(changed.page, undefined)
  assert.doesNotMatch(changed.result, /Page in capture:.*Search|Page in capture:.*Changed during/)
  assert.match(changed.result, /Page in capture:.*unavailable/)
})

test('a screenshot reports the size measured on the page, not a stored size that lags a resize', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shot-size-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const f = fixture({ action: 'screenshot', folder })
  delete f.options.browserActionApproval.element
  f.session.viewport = { width: 1440, height: 900 }
  const shot = await f.handlers.screenshot('', {}, f.options)
  assert.match(shot.result, /^Screenshot captured \(visible page 1000x800;/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { resolveBundledChromiumExecutablePath } from '../../src/main/tools/browser-runtime-paths.mjs'
import { createBrowserPreviewEditing } from '../../src/main/tools/browser-preview-editing.mjs'

test('recorded browser text actions edit the captured page selection and refuse stale or foreign targets', { timeout: 30_000 }, async () => {
  const executablePath = await resolveBundledChromiumExecutablePath()
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })
  const page = await browser.newPage()
  const entry = { binding: { page }, input: Promise.resolve(), paused: false }
  const other = { binding: { page: await browser.newPage() }, input: Promise.resolve(), paused: false }
  const entries = new Map([['one', entry], ['two', other]])
  let native = false
  const editing = createBrowserPreviewEditing({ getEntry: key => entries.get(key), getSession: () => ({ native }) })
  const context = () => editing.context({ threadId: 'one' })
  const edit = (snapshot, action, text = '') => editing.edit({ threadId: 'one', contextId: snapshot.contextId, action, text })
  const setup = async () => {
    await page.bringToFront()
    await page.setContent('<textarea>left selected right</textarea><input id="other" value="untouched"><input id="password" type="password" value="secret"><input id="readonly" readonly value="read only">')
    await page.locator('textarea').evaluate(input => { input.focus(); input.setSelectionRange(5, 13) })
  }
  try {
    await setup()
    await other.binding.page.bringToFront()
    let snapshot = await context()
    assert.deepEqual(Object.keys(snapshot).sort(), ['canCopy', 'canCut', 'canPaste', 'canSelectAll', 'contextId'])
    assert.equal(snapshot.canCut, true)
    assert.equal((await edit(snapshot, 'copy')).text, 'selected')
    await edit(snapshot, 'cut')
    assert.equal(await page.locator('textarea').inputValue(), 'left  right')
    await assert.rejects(edit(snapshot, 'paste', 'wrong'), /target_changed/)

    await setup()
    await page.evaluate(() => { window.events = []; document.addEventListener('input', () => window.events.push('input')); document.addEventListener('paste', () => window.events.push('paste')) })
    snapshot = await context()
    await edit(snapshot, 'paste', 'two\nlines')
    assert.equal(await page.locator('textarea').inputValue(), 'left two\nlines right')
    const events = await page.evaluate(() => window.events)
    assert.equal(events.filter(event => event === 'paste').length, 1)
    assert.ok(events.includes('input'))
    await page.evaluate(() => document.execCommand('undo'))
    assert.equal(await page.locator('textarea').inputValue(), 'left selected right', 'normal undo history survives Paste')

    await setup()
    await page.evaluate(() => document.addEventListener('paste', event => { event.preventDefault(); event.target.setRangeText('handled') }))
    await edit(await context(), 'paste', 'not inserted twice')
    assert.equal(await page.locator('textarea').inputValue(), 'left handled right')

    await setup()
    snapshot = await context()
    await page.locator('#other').focus()
    await assert.rejects(edit(snapshot, 'paste', 'wrong'), /target_changed/)
    assert.equal(await page.locator('#other').inputValue(), 'untouched')
    await setup()
    snapshot = await context()
    await page.locator('textarea').evaluate(input => input.setSelectionRange(0, 0))
    await assert.rejects(edit(snapshot, 'cut'), /target_changed/)
    assert.equal(await page.locator('textarea').inputValue(), 'left selected right')

    await setup()
    snapshot = await context()
    await assert.rejects(editing.edit({ threadId: 'two', contextId: snapshot.contextId, action: 'paste', text: 'foreign' }), /target_changed/)
    await page.locator('textarea').evaluate(input => input.remove())
    await assert.rejects(edit(snapshot, 'paste', 'detached'), /target_changed/)

    await setup()
    await page.locator('#password').evaluate(input => { input.focus(); input.select() })
    snapshot = await context()
    assert.equal(snapshot.canCopy, false)
    assert.equal(snapshot.canCut, false)
    assert.equal(snapshot.canPaste, true)
    await assert.rejects(edit(snapshot, 'copy'), /target_changed/)
    await page.locator('#readonly').evaluate(input => { input.focus(); input.select() })
    snapshot = await context()
    assert.equal(snapshot.canCopy, true)
    assert.equal(snapshot.canCut, false)
    assert.equal(snapshot.canPaste, false)
    assert.equal((await edit(snapshot, 'copy')).text, 'read only')
    await assert.rejects(edit(snapshot, 'paste', 'no'), /target_changed/)

    await page.setContent('<p>Page text</p>')
    await page.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('p')); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range) })
    snapshot = await context()
    assert.equal((await edit(snapshot, 'copy')).text, 'Page text')
    await edit(snapshot, 'selectAll')
    assert.equal(await page.evaluate(() => getSelection().toString()), 'Page text')

    await page.setContent('<iframe src="data:text/html,%3Ctextarea%3Eiframe%20text%3C/textarea%3E"></iframe>')
    assert.equal(await page.evaluate(() => document.querySelector('iframe').contentDocument), null, 'fixture frame has a different origin')
    const frame = page.frames()[1]
    await frame.locator('textarea').evaluate(input => { input.focus(); input.setSelectionRange(0, 6) })
    snapshot = await context()
    assert.equal((await edit(snapshot, 'copy')).text, 'iframe')
    await edit(snapshot, 'paste', 'nested')
    assert.equal(await frame.locator('textarea').inputValue(), 'nested text')

    snapshot = await context()
    await assert.rejects(edit(snapshot, 'paste', 'x'.repeat(10001)), /not_allowed/)
    await page.goto('data:text/html,<input value="new document">')
    await assert.rejects(edit(snapshot, 'paste', 'no'), /target_changed/)
    native = true
    assert.throws(context, /unavailable/)
    native = false
    entry.paused = true
    assert.throws(context, /unavailable/)
    entry.paused = false
    let release
    entry.input = new Promise(resolve => { release = resolve })
    const queued = context()
    entry.binding = { page: other.binding.page }
    release()
    await assert.rejects(queued, /target_changed/)
  } finally { await editing.clear('one'); await editing.clear('two'); await browser.close() }
})

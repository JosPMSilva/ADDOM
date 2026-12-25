import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { describeBrowserApprovalElement } from '../../src/main/tools/browser-element-approval.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

const PAGE = `<button id="pay" onclick="hits++" ondblclick="hits++" oncontextmenu="hits++">Pay</button><input id="who" aria-label="Name">
  <button id="ask" onclick="hits++; window.answer = confirm('Sure?')">Ask</button><script>window.hits = 0</script>`

async function openPage(t) {
  const browser = await chromium.launch({ executablePath: testChromiumPath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: PAGE }))
  await page.goto('https://form.test/')
  const state = { questions: [], dialog: null }
  page.on('dialog', (dialog) => { state.questions = [{ id: `q${Math.random()}` }]; state.dialog = dialog })
  const requests = { questions: () => state.questions, until: async (ready, _ms, signal) => {
    while (!ready() && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1))
  } }
  const actions = createBrowserActionHandlers({ constants: { ELEMENT_TIMEOUT_MS: 1500 }, ensureSessionPage: async () => ({ page, native: { requests } }), refreshSessionTarget: async () => {}, failurePage: () => page })
  const answer = async () => { state.questions = []; await state.dialog.accept() }
  return { page, actions, answer, state }
}

// Each way an element can keep an input waiting, and what makes it ready again.
const BLOCKS = {
  disabled: [(id) => { document.getElementById(id).disabled = true }, (id) => { document.getElementById(id).disabled = false }],
  hidden: [(id) => { document.getElementById(id).style.display = 'none' }, (id) => { document.getElementById(id).style.display = '' }],
  covered: [() => document.body.insertAdjacentHTML('beforeend', '<div id="cover" style="position:fixed;inset:0"></div>'), () => document.getElementById('cover').remove()],
}

for (const [name, input, blocks] of [['click', { selector: '#pay' }, ['disabled', 'hidden', 'covered']], ['double_click', { selector: '#pay' }, ['disabled']],
  ['right_click', { selector: '#pay' }, ['disabled']], ['type', { selector: '#who', text: 'Ada' }, ['disabled', 'hidden']]]) {
  test(`${name} waits for its element, and is not sent once the page asks a question meanwhile`, { skip: testChromiumSkip }, async (t) => {
    const { page, actions, answer } = await openPage(t)
    const id = input.selector.slice(1)
    const acted = () => page.evaluate(() => Boolean(window.hits || document.getElementById('who').value))
    for (const block of blocks) for (const approved of [true, false]) {
      const [close, open] = BLOCKS[block]
      const options = approved ? { browserActionApproval: { action: name, targetOrigin: 'https://form.test',
        element: await describeBrowserApprovalElement(page, await page.$(input.selector), input.selector, 1000) } } : {}
      const label = `${block}, ${approved ? 'approved' : 'without a card'}`
      await page.evaluate(close, id)
      await page.evaluate(`setTimeout(() => { confirm('Sure?'); setTimeout(() => (${open})(${JSON.stringify(id)}), 50) }, 200)`)
      await assert.rejects(actions[name]('', input, options), new RegExp(`^Error: ${name} was not sent: the page asked a question`), label)
      await answer()
      await page.waitForTimeout(400)
      assert.equal(await acted(), false, label)
      // Without a question the same wait ends in the input.
      await page.evaluate(close, id)
      await page.evaluate(`setTimeout(() => (${open})(${JSON.stringify(id)}), 200)`)
      await actions[name]('', input, options)
      assert.equal(await acted(), true, label)
      await page.evaluate(() => { window.hits = 0; document.getElementById('who').value = '' })
    }
  })
}

test('a click that brings up the question itself goes through once', { skip: testChromiumSkip }, async (t) => {
  const { page, actions, answer, state } = await openPage(t)
  const running = actions.click('', { selector: '#ask' }, {})
  while (!state.dialog) await new Promise((resolve) => setTimeout(resolve, 5))
  await answer()
  assert.match(await running, /^Clicked element: #ask/)
  assert.deepEqual(await page.evaluate(() => [window.hits, window.answer]), [1, true])
})

test('an element that never becomes ready still fails with its reason', { skip: testChromiumSkip }, async (t) => {
  const { page, actions } = await openPage(t)
  await page.evaluate(BLOCKS.covered[0])
  await assert.rejects(actions.click('', { selector: '#pay' }, {}), /covers that element/)
  await assert.rejects(actions.click('', { selector: '#gone' }, {}), /#gone/)
  await page.evaluate(() => { document.getElementById('who').readOnly = true })
  await assert.rejects(actions.type('', { selector: '#who', text: 'x' }, {}), /Timeout|editable/i)
  assert.equal(await page.evaluate(() => window.hits), 0)
})

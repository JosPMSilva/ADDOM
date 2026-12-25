import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

import { runBrowserContextEffect } from '../../src/main/tools/browser-context-host.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { createFillForm, describeFillFields } from '../../src/main/tools/browser-tool-fill.mjs'
import { browserActionInputError } from '../../src/main/tools/browser-element-approval.mjs'
import { ORDINARY_BROWSER_ACTIONS } from '../../src/main/chat/approval-grants.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

const FORM = `<form id="request"><label for="who">Name</label><input id="who" value="old"><textarea id="why" aria-label="Reason"></textarea>
  <select id="tool" aria-label="Tool"><option value="a">Binoculars</option><option value="b">Telescope</option></select>
  <label><input type="checkbox" id="rules" checked> I read the rules</label><label id="night"><input type="radio" name="when"> Night</label>
  <input id="short" aria-label="Code" oninput="this.value = this.value.slice(0, 3)">
  <input id="secret" type="password"><button id="send">Send</button></form><form id="other"><input id="mail"></form>`

const fill = (page, fields, approval, { signal, native } = {}) => createFillForm({ ensureSessionPage: async () => ({ page, native }), refreshSessionTarget: async () => {},
  failurePage: () => page, timeoutMs: 1000 })('', { fields }, { signal, ...(approval ? { browserActionApproval: approval } : {}) })

async function openForm(t) {
  const browser = await chromium.launch({ executablePath: testChromiumPath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: FORM }))
  await page.goto('https://form.test/')
  return page
}

test('one step fills every kind of field, and says when the page changed what it got', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  const fields = [{ selector: '#who', text: 'João' }, { selector: '#why', text: 'one\ntwo' }, { selector: '#tool', text: 'Telescope' },
    { selector: '#rules' }, { selector: '#night' }, { selector: '#short', text: '12345' }]
  const shown = await describeFillFields({ page }, page, { fields }, 1000)
  assert.deepEqual(shown.fields.map(({ name }) => name), ['Name', 'Reason', 'Tool', 'I read the rules', '#night', 'Code'])
  const result = await fill(page, fields, { action: 'fill_form', targetOrigin: 'https://form.test', form: shown.form })
  assert.match(result, /^Filled in 6 of 6 fields\.\nField 6 \(#short\) now reads "123"\./)
  assert.deepEqual(await page.evaluate(() => ['who', 'why', 'tool'].map((id) => document.getElementById(id).value)
    .concat(document.getElementById('rules').checked, document.querySelector('[name=when]').checked)), ['João', 'one\ntwo', 'b', true, true])
})

test('passwords, buttons, a second form and unknown fields are refused before anything is filled', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  const first = { selector: '#who', text: 'new' }
  for (const [field, reason] of [[{ selector: '#secret', text: 'x' }, /field 2 \(#secret\) is not a plain form field/], [{ selector: '#send' }, /not a plain form field/],
    [{ selector: '#mail', text: 'x' }, /belongs to another form/], [{ selector: '#gone', text: 'x' }, /no element matched/],
    [{ selector: '#rules', text: 'yes' }, /leave its text out/], [{ selector: '#why' }, /needs text/], [{ x: 5, y: 5, text: 'x' }, /needs a selector/]]) {
    await assert.rejects(describeFillFields({ page }, page, { fields: [first, field] }, 300), reason)
  }
  assert.equal(await page.inputValue('#who'), 'old')
  // The approved form is the only one filled, even if the page swaps a field after approval.
  const { form } = await describeFillFields({ page }, page, { fields: [first] }, 300)
  const result = await fill(page, [first, { selector: '#mail', text: 'x' }, { selector: '#why', text: 'x' }], { action: 'fill_form', targetOrigin: 'https://form.test', form })
  assert.match(result, /^Filled in 1 of 3 fields\.\nStopped at field 2 \(#mail\): it now belongs to another form\. The 1 after it were not tried\./)
})

// Three boxes in a PDF: text at y 10, a checkbox at y 20, nothing below.
function pdfPage() {
  const sent = []
  let field = 'none'
  const page = {
    sent, place: '0,0,1', url: () => 'https://example.com/form.pdf', isClosed: () => false,
    evaluate: async (fn) => (String(fn).includes('contentType') ? 'application/pdf' : { width: 100, height: 100, url: 'https://example.com/form.pdf', title: '' }),
    mouse: { click: async (x, y) => { sent.push(y); field = ({ 10: 'text', 20: 'non-text' })[y] || 'none' } },
    keyboard: { insertText: async (text) => { sent.push(text) }, press: async () => {} },
  }
  const session = { page, native: { pdfCursor: async () => ({ field, place: page.place }) } }
  const run = (fields) => createFillForm({ ensureSessionPage: async () => session, refreshSessionTarget: async () => {}, failurePage: () => page, timeoutMs: 10 })('', { fields }, {})
  return { page, run }
}

test('a PDF form is filled by points, and one that misses does not stop the rest', async () => {
  const { page, run } = pdfPage()
  assert.match(await run([{ x: 1, y: 10, text: 'Ana' }, { x: 1, y: 20 }, { x: 1, y: 20, text: 'X' }]),
    /^Filled in 3 of 3 fields\.\nField 3 \(1, 20\) is a checkbox, option or button: the click changed it/)
  assert.deepEqual(page.sent, [10, 'Ana', 20, 20])
  page.sent.length = 0
  assert.match(await run([{ x: 1, y: 10, text: 'Ana' }, { x: 1, y: 50, text: 'lost' }, { x: 1, y: 10, text: 'later' }]),
    /^Filled in 2 of 3 fields\.\nField 2 \(1, 50\) was not filled in: that point is not in a field\./)
  assert.deepEqual(page.sent, [10, 'Ana', 50, 10, 'later'])
  await assert.rejects(run([{ x: 1, y: 50, text: 'x' }]), /nothing was filled in: none of the points is in a field/)
  await assert.rejects(run([{ x: 1, y: 500, text: 'x' }]), /outside the visible page/)
  await assert.rejects(run([{ selector: '#a', text: 'x' }]), /needs a box number from inspect/)
})

test('a list of fields is needed, up to 50, and an ordinary approval covers it', () => {
  const problem = (fields) => browserActionInputError({ action: 'fill_form', fields })
  assert.match(problem(undefined), /fields is required/)
  assert.match(problem(Array.from({ length: 51 }, () => ({ selector: '#a' }))), /at most 50/)
  assert.match(problem([{ selector: '#a' }, { text: 'x' }]), /field 2 needs a selector/)
  assert.equal(problem([{ x: 1, y: 2, text: '' }]), '')
  assert.ok(ORDINARY_BROWSER_ACTIONS.has('fill_form'))
})

const THREE = [{ selector: '#who', text: 'one' }, { selector: '#why', text: 'two' }, { selector: '#short', text: '3' }]
const valuesOf = (page) => page.evaluate(() => ['who', 'why', 'short'].map((id) => document.getElementById(id).value))

test('Stop ends a fill before the next field, also while it waits for that field', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  await page.evaluate(() => { document.getElementById('why').disabled = true })
  const turn = new AbortController()
  const filling = fill(page, THREE, null, { signal: turn.signal })
  await page.waitForFunction(() => document.getElementById('who').value === 'one')
  turn.abort()
  await page.evaluate(() => { document.getElementById('why').disabled = false })
  assert.match(await filling, /^Filled in 1 of 3 fields\.\nStopped at field 2 \(#why\): the turn was stopped\. The 1 after it were not tried\./)
  assert.deepEqual(await valuesOf(page), ['one', '', ''])
})

test('a field that is no longer the one approved is not filled in', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  const { form, fields } = await describeFillFields({ page }, page, { fields: THREE }, 1000)
  await page.evaluate(() => document.getElementById('why').setAttribute('aria-label', 'Employer'))
  const result = await fill(page, THREE, { action: 'fill_form', targetOrigin: 'https://form.test', form, fields })
  assert.match(result, /^Filled in 1 of 3 fields\.\nStopped at field 2 \(#why\): its name or role changed after approval/)
  assert.deepEqual(await valuesOf(page), ['one', '', ''])
})

test('a question the page asks ends the fill, and nothing more is filled in once it is answered', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  const questions = []
  let answer = null
  page.on('dialog', (dialog) => { questions.push({ id: 'q1' }); answer = dialog })
  await page.evaluate(() => { document.getElementById('who').oninput = () => window.confirm('Sure?') })
  const requests = { questions: () => questions, until: async (ready, _ms, signal) => {
    while (!ready() && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 10))
  } }
  const result = await fill(page, THREE, null, { native: { requests } })
  assert.match(result, /^The page asked a question while the form was being filled in/)
  questions.length = 0
  await answer.accept()
  await page.waitForTimeout(300)
  assert.deepEqual(await valuesOf(page), ['one', '', ''])
})

test('Stop ends an action that is still waiting for its element', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<button id="late" disabled onclick="window.pressed = true">Go</button><select id="city" aria-label="City"><option>Porto</option></select>')
    document.getElementById('who').disabled = true
  })
  const actions = createBrowserActionHandlers({ constants: { ELEMENT_TIMEOUT_MS: 5000 }, ensureSessionPage: async () => ({ page }), refreshSessionTarget: async () => {}, failurePage: () => page })
  const stopWhile = async (run) => {
    const turn = new AbortController()
    const running = run(turn.signal).then(() => 'done', () => 'stopped')
    await page.waitForTimeout(200)
    turn.abort()
    assert.equal(await running, 'stopped')
  }
  await stopWhile((signal) => actions.click('', { selector: '#late' }, { signal }))
  await stopWhile((signal) => actions.double_click('', { selector: '#late' }, { signal }))
  await stopWhile((signal) => actions.type('', { selector: '#who', text: 'x' }, { signal }))
  await stopWhile((signal) => actions.select_option('', { selector: '#city', value: 'Braga' }, { signal }))
  await stopWhile((signal) => fill(page, [{ selector: '#city', text: 'Braga' }], null, { signal }))
  await assert.rejects(actions.click('', { x: 5, y: 5 }, { signal: AbortSignal.abort() }))
  await page.evaluate(() => {
    document.getElementById('late').disabled = false
    document.getElementById('who').disabled = false
    document.getElementById('city').add(new Option('Braga'))
  })
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(() => [window.pressed, document.getElementById('who').value, document.getElementById('city').value]), [undefined, 'old', 'Porto'])
})

test('a stopped action is reported only once every frame of the page has answered', async () => {
  const stopped = async (frames) => {
    const turn = new AbortController()
    let reported = false
    const running = runBrowserContextEffect({ session: {}, page: { frames: () => frames }, action: 'select_option', options: { signal: turn.signal } },
      () => new Promise((_resolve, reject) => { turn.signal.addEventListener('abort', () => reject(turn.signal.reason)) }))
      .catch(() => { reported = true })
    turn.abort()
    await new Promise((resolve) => { setTimeout(resolve, 30) })
    return { running, reported: () => reported }
  }
  let answer
  const slow = await stopped([{ evaluate: async () => 0 }, { evaluate: () => new Promise((resolve) => { answer = resolve }) }])
  assert.equal(slow.reported(), false)
  answer(0)
  await slow.running
  assert.equal(slow.reported(), true)
  // A closed frame has nothing left to do, and a page that never answers does not hold the stop up.
  assert.equal((await stopped([{ evaluate: async () => { throw new Error('closed') } }])).reported(), true)
  const start = Date.now()
  await (await stopped([{ evaluate: () => new Promise(() => {}) }])).running
  assert.ok(Date.now() - start < 3000)
})

test('a list waits for its choice without touching it, also when the page asks a question meanwhile', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  const tool = () => page.evaluate(() => document.getElementById('tool').value)
  await assert.rejects(fill(page, [{ selector: '#tool', text: 'Camera' }]), /it has no option "Camera"/)
  await page.evaluate(() => { document.getElementById('tool').options[1].disabled = true })
  await assert.rejects(fill(page, [{ selector: '#tool', text: 'Telescope' }]), /its option "Telescope" is disabled, so it cannot be chosen/)
  await page.evaluate(() => { setTimeout(() => { document.getElementById('tool').options[1].disabled = false }, 200) })
  assert.match(await fill(page, [{ selector: '#tool', text: 'Telescope' }]), /^Filled in 1 of 1 fields/)
  assert.equal(await tool(), 'b')
  // The driver's own wait made a try about 120 ms in, and that try went through once the question was answered.
  for (let at = 112; at <= 136; at += 3) {
    const questions = []
    let answer = null
    page.once('dialog', (dialog) => { questions.push({ id: 'q' + at }); answer = dialog })
    await page.evaluate((ms) => {
      const list = document.getElementById('tool')
      list.value = 'a'
      list.options[1].disabled = true
      setTimeout(() => { window.confirm('Sure?'); list.options[1].disabled = false }, ms)
    }, at)
    const requests = { questions: () => questions, until: async (ready, _ms, signal) => {
      while (!ready() && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1))
    } }
    assert.match(await fill(page, [{ selector: '#tool', text: 'Telescope' }], null, { native: { requests } }), /^The page asked a question/)
    questions.length = 0
    await answer.accept()
    await page.waitForTimeout(60)
    assert.equal(await tool(), 'a', `question after ${at} ms`)
  }
})

test('a single choice waits by looking only, follows a list the page draws again, and is not made after a question', { skip: testChromiumSkip }, async (t) => {
  const page = await openForm(t)
  let questions = []
  let answer = null
  page.on('dialog', (dialog) => { questions = [{ id: 'q' }]; answer = dialog })
  const requests = { questions: () => questions, until: async (ready, _ms, signal) => {
    while (!ready() && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1))
  } }
  const actions = createBrowserActionHandlers({ constants: { ELEMENT_TIMEOUT_MS: 1500 }, ensureSessionPage: async () => ({ page, native: { requests } }), refreshSessionTarget: async () => {}, failurePage: () => page })
  const choose = (choice) => actions.select_option('', { selector: '#tool', ...choice }, {})
  const tool = () => page.evaluate(() => document.getElementById('tool').value)
  assert.match(await choose({ label: 'Telescope' }), /^Selected option with label "Telescope"/)
  assert.match(await choose({ value: 'a' }), /^Selected option with value "a"/)
  assert.equal(await tool(), 'a')
  await assert.rejects(choose({ value: 'Telescope' }), /it has no option "Telescope"[^]*Run list_options/)
  // The page draws its list again while the choice is awaited.
  await page.evaluate(() => setTimeout(() => {
    document.getElementById('tool').outerHTML = '<select id="tool"><option value="a">Binoculars</option><option value="c">Camera</option></select>'
  }, 200))
  assert.match(await choose({ label: 'Camera' }), /^Selected option/)
  assert.equal(await tool(), 'c')
  await page.evaluate(() => setTimeout(() => {
    window.confirm('Sure?')
    setTimeout(() => document.getElementById('tool').add(new Option('Late', 'late')), 50)
  }, 200))
  await assert.rejects(choose({ value: 'late' }), /select_option was not sent: the page asked a question/)
  questions = []
  await answer.accept()
  await page.waitForTimeout(700)
  assert.equal(await tool(), 'c')
})

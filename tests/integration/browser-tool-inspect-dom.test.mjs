import test from 'node:test'
import assert from 'node:assert/strict'

import { chromium } from 'playwright-core'

import {
  buildDomAccessibilitySnapshot,
  buildDomInspectionSnapshot,
  normalizeBrowserElementSummary,
} from '../../src/main/tools/browser-tool-inspect.mjs'
import { firstCssSelector, formatElementSummary } from '../../src/main/tools/browser-element-summary.mjs'
import { createBrowserActionHandlers } from '../../src/main/tools/browser-tool-actions.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'


const executablePath = testChromiumPath
const skip = testChromiumSkip

const PAGE = `<!doctype html><html><head><style>.hidden-note{display:none}</style></head><body>
  <main id="product">
    <h1>Product title</h1>
    <script>window.tracking = { product: "should not be read" }</script>
    <style>.price { color: red }</style>
    <p class="hidden-note">Hidden note</p>
    <a href="/p/123">Product link</a>
  </main>
  <div id="consent-root"></div>
  <script>
    const root = document.getElementById('consent-root').attachShadow({ mode: 'open' })
    root.innerHTML = '<section><p id="consent-label">Cookie settings</p><button aria-labelledby="consent-label">x</button><button data-testid="accept">Accept all</button></section>'
  </script>
</body></html>`

async function withPage(t, run) {
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(PAGE)
  await run(page)
}

test('a form reads with its labels, groups, types and ticks', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent(`<form><label>Visit date <input type="date" required></label>
      <label for="tool">Instrument</label><select id="tool"><option>Binoculars</option><option>Telescope</option></select>
      <fieldset><legend>Experience</legend><label><input type="radio" name="level"> New to it</label></fieldset>
      <label><input type="checkbox" checked> Send me the <b>newsletter</b></label>
      <label>Password <input type="password" value="hunter2"></label></form>`)
    const lines = async (match) => (await page.evaluate(buildDomInspectionSnapshot, match ? { match } : {})).elements
      .map((element, index) => formatElementSummary(normalizeBrowserElementSummary(element, index)).split(' selector=')[0])
    assert.deepEqual(await lines(), [
      '1. <input> role=textbox type=date name="Visit date" required',
      '2. <select> role=combobox name="Instrument" value="Binoculars"',
      '3. <input> role=radio name="New to it" group="Experience" not checked',
      '4. <input> role=checkbox name="Send me the newsletter" checked',
      '5. <input> role=textbox type=password name="Password" value=[redacted]',
    ])
    assert.equal((await lines({ mode: 'label', needle: 'newsletter' })).length, 1, 'a field is found by its label')
    assert.equal((await page.evaluate(buildDomAccessibilitySnapshot)).children[3].name, 'Send me the newsletter')
  })
})

test('an icon button that names itself and its row keeps both names', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent(`<h3 id="sight">Venus at its best</h3>
      <button id="save" aria-label="Save to calendar" aria-labelledby="save sight"><svg width="9" height="9"></svg></button>`)
    const [button] = (await page.evaluate(buildDomInspectionSnapshot, {})).elements
    assert.equal(normalizeBrowserElementSummary(button, 0).name, 'Save to calendar Venus at its best')
    assert.match(JSON.stringify(await page.evaluate(buildDomAccessibilitySnapshot)), /"Save to calendar Venus at its best"/)
  })
})

test('elements that share a label or an id each get a selector of their own', { skip }, async (t) => {
  await withPage(t, async (page) => {
    const deep = '<div>'.repeat(12)
    await page.setContent(`<ul><li>Ana <button aria-label="Delete">x</button></li><li>Eva <button aria-label="Delete">x</button></li></ul>
      <button id="twice">One</button><button id="twice">Two</button><button aria-label="Only">x</button>
      <section>${deep}<button>Deep one</button></section><section>${deep}<button>Deep two</button></section>`)
    const elements = (await page.evaluate(buildDomInspectionSnapshot, {})).elements.map(normalizeBrowserElementSummary)
    const selectors = elements.map(firstCssSelector)
    assert.equal(selectors.length, 7)
    for (const selector of selectors) assert.equal(await page.locator(selector).count(), 1, selector)
    assert.equal(selectors[4], '[aria-label="Only"]')
    assert.equal(await page.locator(selectors[6]).textContent(), 'Deep two')
  })
})

test('wait_for sees an option that appears in a closed list, and not one of a hidden list', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent('<select id="city"><option>Porto</option></select><select id="off" hidden><option value="Faro">Faro</option></select>')
    const { wait_for: waitFor } = createBrowserActionHandlers({ clipText: String, constants: { ELEMENT_TIMEOUT_MS: 5000, MAX_TEXT_CHARS: 1000 },
      ensureSessionPage: async () => ({ page }), getExistingSession: async () => ({ page }), refreshSessionTarget: async () => {} })
    const approved = { browserActionApproval: { action: 'wait_for', targetOrigin: 'about:blank' } }
    for (const options of [{}, approved]) {
      await page.evaluate(() => { document.querySelector('[value=Braga]')?.remove(); setTimeout(() => document.querySelector('#city').add(new Option('Braga', 'Braga')), 300) })
      const started = Date.now()
      assert.match(await waitFor('', { selector: '#city option[value="Braga"]' }, options), /now visible/)
      assert.ok(Date.now() - started < 3000)
      await assert.rejects(waitFor('', { selector: '#off option', timeout_ms: 1000 }, options), /#off option/)
    }
  })
})

test('boxes that react to a click are listed, each once, with a selector that clicks them', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent(`<style>.tile, .arrow { cursor: pointer }</style>
      <div class="tile" id="X{4}Drawings"><b>Drawings</b> <span>4</span></div>
      <table><tr><td>Noise study</td><td onclick="document.title = 'noise'"><img class="arrow" width="16" height="16"></td></tr>
        <tr><td>Cost estimate</td><td><img class="arrow" width="16" height="16"></td></tr></table>
      <a href="/x" class="tile"><span class="tile">Link</span></a><p>Plain text</p>
      <div class="tile" style="display:none">Closed menu</div>
      <input type="file" title="Pick a file" style="opacity:0">`)
    const find = async (match) => (await page.evaluate(buildDomInspectionSnapshot, match ? { match } : {})).elements
      .map((element, index) => normalizeBrowserElementSummary(element, index))
    const lines = (elements) => elements.map((element) => `${element.tag} ${element.name || element.group} ${element.suggestedActions}`)
    assert.deepEqual(lines(await find()), [
      'div Drawings 4 click', 'td Noise study click', 'img Cost estimate click', 'a Link click', 'input Pick a file upload_file',
    ])
    const [arrow] = await find({ mode: 'text', needle: 'noise' })
    await page.click(firstCssSelector(arrow))
    assert.equal(await page.title(), 'noise')
    const [tile] = await find({ mode: 'text', needle: 'drawings' })
    assert.equal(tile.name, 'Drawings 4')
  })
})

test('an invalid selector returns a selector error instead of throwing in the page', { skip }, async (t) => {
  await withPage(t, async (page) => {
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { selector: '/p/' })
    assert.equal(snapshot.selectorError, '/p/')
    assert.deepEqual(snapshot.elements, [])
  })
})

test('inspection reaches open shadow roots and builds a path the action engine can follow', { skip }, async (t) => {
  await withPage(t, async (page) => {
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'text', needle: 'accept all' } })
    assert.equal(snapshot.elements.length, 1)
    const [accept] = snapshot.elements
    assert.equal(accept.inShadowRoot, true)
    assert.equal(accept.attributes['data-testid'], 'accept')
    assert.equal(await page.locator(accept.nthOfTypeSelector).textContent(), 'Accept all')

    const labelled = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'name', needle: 'cookie settings' } })
    assert.equal(labelled.elements[0]?.tag, 'button')

    const tree = await page.evaluate(buildDomAccessibilitySnapshot)
    assert.ok(tree.children.some((child) => child.role === 'button' && child.name === 'Accept all'))
  })
})

test('text matching runs before the element limit', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.evaluate(() => {
      for (let index = 0; index < 600; index += 1) document.body.prepend(Object.assign(document.createElement('button'), { textContent: `Filler ${index}` }))
    })
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { limit: 500, match: { mode: 'auto', needle: 'accept all' } })
    assert.equal(snapshot.elements.length, 1)
  })
})

function handlersFor(page) {
  const session = { page }
  return createBrowserActionHandlers({
    clipText: String, constants: { ELEMENT_TIMEOUT_MS: 2000, MAX_TEXT_CHARS: 20000 },
    ensureSessionPage: async () => session, getExistingSession: async () => session, refreshSessionTarget: async () => {},
  })
}
const approved = (action) => ({ browserActionApproval: { action, targetOrigin: 'about:blank' } })

test('read_text with a selector excludes script, style and hidden text', { skip }, async (t) => {
  await withPage(t, async (page) => {
    const text = await handlersFor(page).read_text('', { selector: '#product' }, approved('read_text'))
    assert.match(text, /Product title/)
    assert.doesNotMatch(text, /should not be read|color: red|Hidden note/)
  })
})

test('read_text on a field gives what it holds, and never a password', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent(`<label>Visit date <input id="date" type="date" value="2026-01-15"></label>
      <label>Place <input id="place"></label><label>Notes <textarea id="notes">old</textarea></label>
      <label>Tool <select id="tool"><option value="b">Binoculars</option><option value="t" selected>Telescope</option></select></label>
      <label>Password <input id="secret" type="password" value="hunter2"></label>`)
    await page.fill('#notes', 'Clear sky\n\nGood seeing')
    const read = (selector) => handlersFor(page).read_text('', { selector }, approved('read_text'))
    assert.equal(await read('#date'), '<input> role=textbox type=date name="Visit date" value="2026-01-15"')
    assert.match(await read('#place'), /name="Place".*\(empty field\)$/)
    assert.equal(await read('#notes'), 'Clear sky\n\nGood seeing')
    assert.match(await read('#tool'), /name="Tool.*value="t"/)
    const secret = await read('#secret')
    assert.match(secret, /value=\[redacted\]/)
    assert.doesNotMatch(secret, /hunter2/)
  })
})

test('find_elements reports an invalid selector without a stack trace and finds shadow content', { skip }, async (t) => {
  await withPage(t, async (page) => {
    const handlers = handlersFor(page)
    await assert.rejects(
      () => handlers.find_elements('', { mode: 'selector', query: '/p/' }, approved('find_elements')),
      (error) => /^Invalid CSS selector: \/p\/\./.test(error.message) && !/\n\s+at /.test(error.message),
    )
    const found = await handlers.find_elements('', { mode: 'text', query: 'Accept all' }, approved('find_elements'))
    assert.match(found, /<button> role=button name="Accept all" in-shadow-root/)
  })
})

test('an id repeated in two shadow roots gives each widget its own selector', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.evaluate(() => {
      for (const label of ['first action', 'second action']) {
        const host = document.body.appendChild(document.createElement('div'))
        host.attachShadow({ mode: 'open' }).innerHTML = `<button id="accept">${label}</button>`
      }
    })
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'text', needle: 'second action' } })
    const second = normalizeBrowserElementSummary(snapshot.elements[0])
    const [strong] = second.selectors
    assert.equal(strong.type, 'id')
    assert.equal(await page.locator(strong.selector).textContent(), 'second action')
    const fallback = second.selectors.find((candidate) => candidate.type === 'nth-of-type')
    assert.equal(await page.locator(fallback.selector).textContent(), 'second action')
  })
})

test('a position path leaves a deep shadow root through its host', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent('<main><div></div><div></div></main>')
    await page.evaluate(() => {
      for (const [index, host] of [...document.querySelectorAll('div')].entries()) {
        host.attachShadow({ mode: 'open' }).innerHTML = `${'<section>'.repeat(9)}<button>Pay ${index}</button>${'</section>'.repeat(9)}`
      }
    })
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'text', needle: 'Pay 1' } })
    const button = snapshot.elements.find((element) => element.tag === 'button')
    const found = page.locator(button.nthOfTypeSelector)
    assert.equal(await found.count(), 1)
    assert.equal(await found.textContent(), 'Pay 1')
  })
})

test('a position path numbers only the steps whose tag is repeated', { skip }, async (t) => {
  await withPage(t, async (page) => {
    await page.setContent('<main><h1>Bread</h1><ul><li>Rye</li><li><button>Remove</button></li></ul></main>')
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'text', needle: 'Remove' } })
    const button = snapshot.elements.find((element) => element.tag === 'button')
    assert.equal(button.nthOfTypeSelector, 'body > main > ul > li:nth-of-type(2) > button')
  })
})

const SECRET = 'SYNTHETIC-SECRET-VALUE'
const FORM_PAGE = `<!doctype html><html><head>
  <meta name="description" content="A public description">
  <meta property="og:title" content="Public title">
  <meta name="csrf-token" content="${SECRET}-csrf">
  <meta name="API-Token" content="${SECRET}-api">
  <meta name="author" content="Ada">
</head><body>
  <form>
    <input id="user" name="username" value="visible-user">
    <input id="pw" type="password" value="${SECRET}-pw">
    <input id="otp" autocomplete="one-time-code" value="${SECRET}-otp">
    <input id="card" name="card-number" value="${SECRET}-card">
    <textarea id="note" aria-label="API key" >${SECRET}-key</textarea>
    <input id="spin" name="shipping-spinner" value="shipping-ok">
    <button>Sign in</button>
  </form>
</body></html>`

async function withFormPage(t, run) {
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(FORM_PAGE)
  await run(page)
}

test('inspect and the fallback accessibility tree never carry typed secrets', { skip }, async (t) => {
  await withFormPage(t, async (page) => {
    const inspection = await page.evaluate(buildDomInspectionSnapshot, {})
    const normalized = inspection.elements.map((element, index) => normalizeBrowserElementSummary(element, index))
    assert.ok(!JSON.stringify(normalized).includes(SECRET))
    assert.equal(normalized.find((element) => element.type === 'password')?.valueRedacted, true)
    assert.ok(normalized.some((element) => element.value === 'visible-user'), 'ordinary fields stay readable')
    assert.ok(normalized.some((element) => element.value === 'shipping-ok'), 'no false positive on look-alike names')
    assert.ok(normalized.some((element) => element.name === 'Sign in' || element.text === 'Sign in'))

    const tree = await page.evaluate(buildDomAccessibilitySnapshot)
    assert.ok(!JSON.stringify(tree).includes(SECRET))
  })
})

test('find_elements cannot locate a password field by its value', { skip }, async (t) => {
  await withFormPage(t, async (page) => {
    const snapshot = await page.evaluate(buildDomInspectionSnapshot, { match: { mode: 'auto', needle: SECRET.toLowerCase() } })
    assert.equal(snapshot.elements.length, 0)
  })
})

test('get_page_info omits credential-bearing meta tags and keeps public ones', { skip }, async (t) => {
  await withFormPage(t, async (page) => {
    const text = await handlersFor(page).get_page_info('', {}, approved('get_page_info'))
    assert.ok(!text.includes(SECRET))
    assert.match(text, /description: A public description/)
    assert.match(text, /og:title: Public title/)
    assert.match(text, /author: Ada/)
  })
})

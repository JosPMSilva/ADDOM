import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { explainElementLookup } from '../../src/main/tools/browser-element-approval.mjs'
import { buildBrowserPolicyFailure } from '../../src/main/chat/approval-policy-failures.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

const PAGE = `<style>@media(max-width:700px){.wide{display:none}}</style>
  <nav class="wide"><button data-view="log">Log</button></nav><button style="visibility:hidden" id="ghost">Ghost</button>
  <button class="two" hidden>One</button><button class="two">Two</button>`

test('an element that exists but is hidden is not reported as missing', { skip: testChromiumSkip }, async (t) => {
  const browser = await chromium.launch({ executablePath: testChromiumPath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 600, height: 800 } })
  await page.setContent(PAGE)
  const look = async (selector, timeout = 200) => {
    const root = await page.$('html')
    try { await root.waitForSelector(selector, { state: 'visible', timeout }) } catch (error) { return explainElementLookup(error, root, selector, 5000) }
    return null
  }
  const menu = await look('.wide [data-view="log"]')
  assert.equal(menu.code, 'browser_element_not_found')
  assert.equal(menu.message, 'Selector ".wide [data-view=\\"log\\"]" matches an element that is hidden at the current page size, 600x800; nothing was done. '
    + 'Open whatever contains it, use the control this size shows instead, or change the size with set_viewport.')
  assert.match((await look('#ghost')).message, /matches an element that is hidden/)
  const absent = await look('#absent')
  assert.match(absent.message, /^No element matched selector "#absent" within 5 s/)
  assert.equal(absent.elementHidden, undefined)

  const failure = Object.assign(new Error('gone'), { code: 'other' })
  assert.equal(await explainElementLookup(failure, page, '#ghost', 5000), failure)
  const said = await explainElementLookup({ code: 'browser_element_not_found' }, page, '.two', 5000)
  assert.match(said.message, /matches 2 elements, and the first is hidden at the current page size, 600x800; nothing was done\. Use a selector for the visible one\./)

  await page.setViewportSize({ width: 1200, height: 800 })
  // This one is there to be found, so a busy computer gets time to find it.
  assert.equal(await look('.wide [data-view="log"]', 10_000), null)

  const approvalPolicy = buildBrowserPolicyFailure({ action: 'click' }, menu)
  assert.equal(buildDeniedToolCallResult({ toolName: 'browser_action', denyReason: 'policy_denied', approvalPolicy }).result,
    `Browser element hidden: browser_action. This tool call did not run. ${menu.message}`)
})

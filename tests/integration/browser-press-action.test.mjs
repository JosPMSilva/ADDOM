import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as browser from '../../src/main/tools/browser-tool.mjs'
import * as tabs from '../../src/main/tools/browser-tool-tabs.mjs'
import { createBrowserContextWiring } from '../../src/main/tools/browser-context-wiring.mjs'
import { configureBrowserContextHost } from '../../src/main/tools/browser-context-host.mjs'
import { createBrowserTabStore } from '../../src/main/tools/browser-tab-store.mjs'
import { browserActionInputError } from '../../src/main/tools/browser-element-approval.mjs'
import { WEB_AND_COMMAND_TOOLS } from '../../src/main/tools/tool-definitions-web.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-press-'))
process.env.ADDOM_USER_DATA_PATH = path.join(scratch, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const root = path.join(scratch, 'project')
fs.mkdirSync(root)
// Every key the page receives is logged with whether the browser marked it as real input.
fs.writeFileSync(path.join(root, 'keys.html'), `<title>Keys</title>
<dialog id="dlg" open>Dialog</dialog>
<form method="post" action="keys.html?sent=1"><input id="q" name="q"></form>
<script>
  window.keys = []
  addEventListener('keydown', (event) => keys.push({ key: event.key, trusted: event.isTrusted, ctrl: event.ctrlKey, meta: event.metaKey }), true)
  addEventListener('keydown', (event) => { if (event.key === 'Escape') document.getElementById('dlg').close() })
</script>`)
const { activeThread: { id: threadId } } = registerProject(root)
const options = { threadId, turnId: 'press-turn', userDataPath: path.join(scratch, 'browser') }
const pressFacts = () => readContinuitySources({ threadId }).sources.flatMap(s => s.meta?.executionFacts || [])
  .filter(fact => fact.type === 'browser_action' && fact.payload.action === 'press' && fact.payload.phase === 'settled')
  .map(fact => fact.payload)
browser.configureBrowserTabStore(createBrowserTabStore({ file: path.join(scratch, 'tabs.json') }))
const wiring = createBrowserContextWiring({ host: { ...browser, ...tabs }, appendEvent })
configureBrowserContextHost(wiring)
test.after(async () => {
  configureBrowserContextHost(null)
  await browser.closeAllBrowserTools()
  browser.configureBrowserTabStore(null)
  closeDb()
})

const pageKeys = async () => JSON.parse(String(await browser.browserAction(root, { action: 'execute_js', code: 'JSON.stringify(window.keys)' }, options))
  .match(/\[.*\]/s)?.[0] || '[]')

test('browser_action offers press with a key of at most 32 characters', () => {
  const definition = WEB_AND_COMMAND_TOOLS.find(tool => tool.name === 'browser_action')
  assert.equal(definition.parameters.properties.action.enum.includes('press'), true)
  assert.equal(definition.parameters.properties.key.maxLength, 32)
  assert.match(definition.parameters.properties.key.description, /Ctrl\+N, Ctrl\+T or Ctrl\+W never reach the page/)
  assert.match(browserActionInputError({ action: 'press' }), /key is required for the press action/)
  assert.match(browserActionInputError({ action: 'press', key: 'Control+Shift+Alt+Meta+ArrowRightX' }), /at most 32 characters/)
  // A selector is optional: the key then goes to whatever has focus.
  assert.equal(browserActionInputError({ action: 'press', key: 'Escape' }), '')
})

test('press sends real keys, records the key, and a dismissing Escape is not a navigation', async () => {
  appendEvent(threadId, { turnId: options.turnId, kind: 'user_message', role: 'user', content: 'Check the keyboard handling' })
  await browser.browserAction(root, { action: 'open_file', path: 'keys.html' }, options)
  const result = String(await browser.browserAction(root, { action: 'press', key: 'Escape' }, options))
  assert.match(result, /^Pressed "Escape" on the focused element/)
  assert.match(result, /\nADDOM cannot see what else this key did\. Read the page or take a screenshot before saying it had an effect\.$/)
  const escape = pressFacts().at(-1)
  assert.deepEqual(escape.target, { kind: 'key', key: 'Escape' })
  assert.deepEqual(escape.effects, { navigation: false, formSubmission: false })
  assert.equal(escape.outcome, 'completed')
  const open = await browser.browserAction(root, { action: 'execute_js', code: 'document.getElementById("dlg").open' }, options)
  assert.match(String(open), /false/)

  await browser.browserAction(root, { action: 'press', key: 'ControlOrMeta+a', selector: '#q' }, options)
  const keys = await pageKeys()
  assert.equal(keys.every(key => key.trusted === true), true)
  assert.equal(keys.some(key => key.key === 'a' && (key.ctrl || key.meta)), true)
})

test('press says which element has focus, by role and name and never by what was typed', async () => {
  fs.writeFileSync(path.join(root, 'focus.html'), `<title>Focus</title><button>Save "all"</button>
<label>Password <input type="password" value="hunter2"></label><label>City <input value="Private town"></label><input>`)
  await browser.browserAction(root, { action: 'open_file', path: 'focus.html' }, options)
  const tab = async () => String(await browser.browserAction(root, { action: 'press', key: 'Tab' }, options)).match(/^(?:Focus now|Nothing on).*$/m)?.[0]
  assert.equal(await tab(), 'Focus now: button "Save \\"all\\""')
  assert.equal(await tab(), 'Focus now: textbox "Password"')
  assert.equal(await tab(), 'Focus now: textbox "City"')
  assert.equal(await tab(), 'Focus now: textbox without a name')
  await browser.browserAction(root, { action: 'execute_js', code: 'document.activeElement.blur()' }, options)
  assert.match(String(await browser.browserAction(root, { action: 'press', key: 'Escape' }, options)), /\nNothing on the page has focus now\.\n/)
  await browser.browserAction(root, { action: 'open_file', path: 'keys.html' }, options)
})

test('Enter in a form field records a form submission, as a click on submit does', async () => {
  await browser.browserAction(root, { action: 'type', selector: '#q', text: 'hello' }, options)
  const result = String(await browser.browserAction(root, { action: 'press', key: 'Enter', selector: '#q' }, options))
  assert.match(result, /^Pressed "Enter" in /)
  const enter = pressFacts().at(-1)
  assert.equal(enter.target.kind, 'element')
  assert.equal(enter.effects.formSubmission, true)
  assert.equal(enter.effects.navigation, true)
})

test('an unknown key name is reported as a retryable input mistake', async () => {
  await assert.rejects(browser.browserAction(root, { action: 'press', key: 'Foo' }, options), (error) => {
    assert.match(error.message, /not a known keyboard key/)
    assert.match(error.message, /ControlOrMeta\+Shift\+K/)
    return true
  })
})

test('press refuses copy, cut and paste shortcuts, which reach the user clipboard in the panel', () => {
  for (const key of ['Control+v', 'ControlOrMeta+v', 'Meta+V', 'Control+Shift+v', 'ControlOrMeta+KeyV', 'Control+c', 'Meta+x',
    'Shift+Insert', 'Control+Insert', 'Shift+Delete']) {
    assert.match(browserActionInputError({ action: 'press', key }), /copy, cut or paste/, key)
  }
  for (const key of ['v', 'Control+a', 'ControlOrMeta+k', 'Shift+Tab', 'Delete', 'Insert', 'Alt+v']) {
    assert.equal(browserActionInputError({ action: 'press', key }), '', key)
  }
})

test('a key is reported as closing its tab only when it was sent; a tab closed before that is a failure', async (t) => {
  const { createPressAction } = await import('../../src/main/tools/browser-tool-press.mjs')
  // A fake page with no recorded browser session: the handler alone, without the evidence host.
  configureBrowserContextHost(null)
  t.after(() => configureBrowserContextHost(wiring))
  let closed = true
  let pressed = 0
  const page = {
    isClosed: () => closed,
    // A page handler that closes its tab ends the press with Playwright's closed-target error.
    keyboard: { press: async () => { pressed += 1; closed = true; throw new Error('Target page, context or browser has been closed') } },
    url: () => 'about:blank',
  }
  const press = createPressAction({ ensureSessionPage: async () => ({ page }), refreshSessionTarget: async () => {},
    failurePage: () => null, timeoutMs: 1000 })
  await assert.rejects(press('', { action: 'press', key: 'Escape' }), /closed before the key was pressed/)
  assert.equal(pressed, 0)
  closed = false
  assert.match(String(await press('', { action: 'press', key: 'Escape' })), /The page closed\.$/)
  assert.equal(pressed, 1)
  await assert.rejects(press('', { action: 'press', key: 'Control+v' }), /copy, cut or paste/)
})

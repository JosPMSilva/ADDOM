import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as browser from '../../src/main/tools/browser-tool.mjs'
import { resolveToolFailureClass } from '../../src/main/chat/tool-failure-classifier.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-execute-js-timeout-'))
const root = path.join(scratch, 'project')
fs.mkdirSync(root)
fs.writeFileSync(path.join(root, 'a.html'), '<title>Spin</title><p>page</p>')
const options = { threadId: 'execute-js-timeout', turnId: 'turn', userDataPath: path.join(scratch, 'browser') }
test.after(async () => { await browser.closeAllBrowserTools(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('a script that spins past its budget is stopped, keeps its uncertain code and is not classed as a plain timeout', async () => {
  await browser.browserAction(root, { action: 'launch', headless: true }, options)
  await browser.browserAction(root, { action: 'open_file', path: 'a.html' }, options)
  let failure
  await assert.rejects(browser.browserAction(root, { action: 'execute_js', code: 'while (true) {}' }, options), error => {
    failure = error
    return true
  })
  assert.equal(failure.code, 'browser_execution_uncertain')
  assert.match(failure.message, /^browser_action\(execute_js\) failed: .*outcome is unknown/)
  assert.equal(resolveToolFailureClass({ toolName: 'browser_action', result: failure.message, toolErrorCode: failure.code }), 'BROWSER_EXECUTION_UNCERTAIN')
  assert.equal(resolveToolFailureClass({ toolName: 'browser_action', result: 'Navigation timed out.' }), 'BROWSER_TIMEOUT')
  // The tab is usable again: the spinning script was terminated, not abandoned.
  assert.match(await browser.browserAction(root, { action: 'execute_js', code: 'document.title' }, options), /Spin/)
})

test('stopping a script that is only awaiting past its budget leaves the page running its own work', async () => {
  await assert.rejects(browser.browserAction(root, { action: 'execute_js',
    code: 'window.later = 0; setTimeout(() => { window.later += 1 }, 10500); await new Promise(resolve => setTimeout(resolve, 11000)); return 1' }, options),
  error => error.code === 'browser_execution_uncertain')
  // Runtime.terminateExecution is documented to stop "the current or next" script: the page's own timer must still run.
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await browser.browserAction(root, { action: 'execute_js', code: 'String(window.later)' }, options), '1')
})

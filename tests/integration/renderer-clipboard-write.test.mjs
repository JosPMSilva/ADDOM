import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { writeClipboardText } from '../../src/renderer/utils/clipboard-write.mjs'

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
afterEach(() => {
  delete globalThis.window
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
})
const setNavigatorClipboard = (clipboard) => Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true })

test('copy goes through the app clipboard bridge, not the denied browser permission', async () => {
  const written = []
  globalThis.window = { addom: { clipboard: { writeText: async (value) => { written.push(value); return true } } } }
  setNavigatorClipboard({ writeText: async () => { throw new Error('NotAllowedError: Write permission denied.') } })
  assert.equal(await writeClipboardText('final answer'), true)
  assert.deepEqual(written, ['final answer'])
})

test('outside the app the browser clipboard is used; empty text copies nothing', async () => {
  const written = []
  setNavigatorClipboard({ writeText: async (value) => { written.push(value) } })
  assert.equal(await writeClipboardText('x'), true)
  assert.equal(await writeClipboardText(''), false)
  assert.deepEqual(written, ['x'])
})

test('chat and settings copy actions no longer call navigator.clipboard directly', () => {
  for (const file of [
    'src/renderer/components/chat/CopyBlockButton.jsx',
    'src/renderer/components/chat/use-file-changes-controller.mjs',
    'src/renderer/components/settings/OpenAIPlanAccountLines.jsx',
  ]) {
    const source = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /navigator\.clipboard/, file)
    assert.match(source, /writeClipboardText/, file)
  }
})

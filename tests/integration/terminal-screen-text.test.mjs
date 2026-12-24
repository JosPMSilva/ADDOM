import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/xterm'
import { boundTerminalOutputText, extractTerminalOutputContext } from '../../src/renderer/components/terminal/terminal-output-context.mjs'
import { extractTerminalBufferText, offerTerminalScreenText, readTerminalScreenText } from '../../src/renderer/components/terminal/terminal-screen-text.mjs'

async function screenOf(data, options = {}) {
  const terminal = new xterm.Terminal({ cols: 20, rows: 5, allowProposedApi: true, ...options })
  await new Promise((resolve) => terminal.write(data, resolve))
  return terminal
}

test('a line wrapped by a narrow panel is read as one line, with the space it broke at', async () => {
  const terminal = await screenOf('keep the keyboard in the form\r\nnext')
  assert.equal(extractTerminalBufferText(terminal), 'keep the keyboard in the form\nnext')
  const spaced = await screenOf('exactly nineteen a. then more\r\n')
  assert.equal(extractTerminalBufferText(spaced), 'exactly nineteen a. then more')
  terminal.dispose()
  spaced.dispose()
})

test('the last error is read from the screen, without progress lines drawn over since', async () => {
  const raw = 'Tests 1/9\rTests 5/9\rTests 9/9\r\nError: no file\r\n'
  const terminal = await screenOf(raw)
  const output = extractTerminalOutputContext({
    mode: 'recent_tail', rawOutput: raw, fullScrollbackText: extractTerminalBufferText(terminal),
  })
  assert.equal(output.text, 'Tests 9/9\nError: no file')
  terminal.dispose()
})

test('trimmed output starts at a whole line', () => {
  assert.equal(boundTerminalOutputText('first line\nsecond line\nthird', 14).text, 'third')
  assert.equal(boundTerminalOutputText('first line\nsecond line\nthird', 17).text, 'second line\nthird')
  assert.equal(boundTerminalOutputText('x'.repeat(30), 10).text, 'x'.repeat(10))
})

test('a terminal offers its text only while it is on screen', () => {
  const withdrawFirst = offerTerminalScreenText('a', () => ({ visibleText: 'one' }))
  const withdrawSecond = offerTerminalScreenText('a', () => ({ visibleText: 'two' }))
  withdrawFirst()
  assert.deepEqual(readTerminalScreenText('a'), { visibleText: 'two' })
  withdrawSecond()
  assert.deepEqual(readTerminalScreenText('a'), {})
})

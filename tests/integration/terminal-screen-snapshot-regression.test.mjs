import test from 'node:test'
import assert from 'node:assert/strict'
import { createReadSnapshot } from '../../src/main/tools/terminal-session-snapshots.mjs'
import { getTerminalArchiveOutputText } from '../../src/renderer/components/terminal/terminal-session-display.mjs'

const redraw = 'PS C:\\project> n\rPS C:\\project> no\rPS C:\\project> nod\rPS C:\\project> node\r\nWelcome to Node\r\n> '
const powershellRedraw = '\u001b[4;1HPS C:\\project> node\r\n>> first\r\n>> second\u001b[5;1H>> first edited\u001b[K\u001b[4;1HPS C:\\project> node\u001b[K\u001b[6;1H>> second edited\u001b[K'

test('model plain snapshot applies line redraws rather than concatenating typed prefixes', async () => {
  const snapshot = await createReadSnapshot({ id: 'snapshot', cols: 80, rows: 24, outputSequence: 1, outputBuffer: [{ sequence: 1, data: redraw }] }, { mode: 'plain_text_tail' })
  assert.match(snapshot.output.text, /PS C:\\project> node\nWelcome to Node/)
  assert.doesNotMatch(snapshot.output.text, /nnonodnode/)
})

test('PowerShell archive cursor redraws appear in screen order instead of arrival order', async () => {
  const text = await getTerminalArchiveOutputText({ outputTail: [{ data: powershellRedraw, cols: 80, rows: 24 }] })
  assert.match(text, /PS C:\\project> node\r\n>> first edited\r\n>> second edited/)
  assert.equal((text.match(/PS C:/g) || []).length, 1)
})

test('output arriving while a snapshot parses remains visible to the next poll', async () => {
  const session = { id: 'poll', cols: 80, rows: 24, outputSequence: 1,
    outputBuffer: [{ sequence: 1, data: 'first\r\n' }] }
  const pending = createReadSnapshot(session, { mode: 'plain_text_tail' })
  session.outputBuffer.push({ sequence: 2, data: 'second\r\n' })
  session.outputSequence = 2
  const first = await pending
  assert.equal(first.output.nextSequence, 1)
  assert.doesNotMatch(first.output.text, /second/)
  const next = await createReadSnapshot(session, { mode: 'plain_text_tail', sinceSequence: first.output.nextSequence })
  assert.equal(next.output.nextSequence, 2)
  assert.match(next.output.text, /second/)
})

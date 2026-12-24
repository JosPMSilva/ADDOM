import test from 'node:test'
import assert from 'node:assert/strict'
import { Terminal } from '@xterm/xterm/lib/xterm.mjs'
import { getTerminalArchiveOutputText, getTerminalSecondaryIdentity } from '../../src/renderer/components/terminal/terminal-session-display.mjs'

const raw = 'Windows\r\nCopyright\r\n\r\nC:\\fixture>'
  + '\u001b[4;54Hnpm start\u001b[4;80H\r\n'
  + '\u001b]0;npm start\u001b\\\r\n> fixture start\r\n> node server.js\r\n\r\n'
  + 'Listening\r\nData directory: C:\\Users\\example\\fixture\r\n'
  + 'Terminate batch job (Y/N)? \u001b[10;28HY\u001b[10;29H\r\nC:\\fixture>'

async function render(text, rows) {
  const terminal = new Terminal({ cols: 120, rows })
  try {
    await new Promise(resolve => terminal.write(text, resolve))
    return Array.from({ length: terminal.buffer.active.length }, (_, i) => terminal.buffer.active.getLine(i).translateToString(true)).join('\n')
  } finally { terminal.dispose() }
}

test('archived cursor movement cannot overwrite captured text when the dock has another height', async () => {
  const transcript = await getTerminalArchiveOutputText({ outputTail: [{ data: raw, cols: 120, rows: 8 }] })
  for (const rows of [8, 12, 24, 40]) {
    const visible = await render(transcript, rows)
    assert.match(visible, /Data directory: C:\\Users\\example\\fixture/)
    assert.match(visible, /Terminate batch job \(Y\/N\)\? Y/)
  }
  assert.doesNotMatch(transcript, new RegExp(String.raw`\u001b|\u009b|0;npm start`))
})

test('archive applies backspace and carriage return while consuming title and terminal reply controls', async () => {
  const transcript = await getTerminalArchiveOutputText({ outputTail: [{ data: '\u001b]0;title\u0007A\bB\rC\u001b[6n\u0007\r\n' }] })
  assert.equal(transcript, 'C')
})

test('a terminal session line names its thread by title, never by internal ID', () => {
  const session = { cwd: '/work/app', scope: 'workspace', threadId: 'thread_1' }
  assert.equal(getTerminalSecondaryIdentity(session), '/work/app · Workspace')
  assert.equal(
    getTerminalSecondaryIdentity({ ...session, metadata: { threadTitleHint: 'Fix the build' } }),
    '/work/app · Workspace · Fix the build',
  )
})

test('an archived terminal line is shown in the reader language, not the English label stored at close', () => {
  const archived = { cwd: '/work/app', scope: 'workspace', openedBy: 'user', displayLabelSecondary: '/work/app · Workspace · User' }
  const labels = { workspace: 'Área de trabalho', user: 'Usuário', ai: 'IA' }
  assert.equal(getTerminalSecondaryIdentity(archived, { labels }), '/work/app · Área de trabalho · Usuário')
  assert.equal(getTerminalSecondaryIdentity({ ...archived, openedBy: 'model' }, { labels }), '/work/app · Área de trabalho · IA')
})

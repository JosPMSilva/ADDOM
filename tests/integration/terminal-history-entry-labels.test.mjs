import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBrowserSessionEntries, firstEchoedCommand } from '../../src/renderer/components/chat/chat-terminal-dock-browser-entries.mjs'

test('terminal history distinguishes sessions by exact start time and first echoed command', async () => {
  const entries = buildBrowserSessionEntries({ locale: 'en', archivedSessions: [
    { sessionId: 'one', cwd: 'C:\\project', shellKind: 'cmd', openedAt: 1790898790000,
      outputTail: [{ data: '\u001b[2J\r\nC:\\project>node scripts/server.mjs\r\nReady\r\n' }] },
    { sessionId: 'two', cwd: 'C:\\project', shellKind: 'powershell', openedAt: 1790898795000,
      outputTail: [{ data: '\r\nPS C:\\project>npm run dev\r\nReady\r\n' }] },
  ] }).historyBrowserEntries
  assert.equal(await firstEchoedCommand(entries[0].archive), 'node scripts/server.mjs')
  assert.equal(await firstEchoedCommand(entries[1].archive), 'npm run dev')
  assert.match(entries[0].meta, /Started/)
  assert.notEqual(entries[0].tooltip, entries[1].tooltip)
})

test('history does not guess a first command from a trimmed tail or application output', () => {
  for (const session of [
    { outputTruncated: true, outputTail: [{ data: 'C:\\project>later command\r\n' }] },
    { outputTail: [{ data: 'Program says > run me\r\n' }] },
    { outputTail: [] },
  ]) {
    const entry = buildBrowserSessionEntries({ archivedSessions: [
      { sessionId: 'unknown', cwd: 'C:\\project', shellKind: 'cmd', ...session },
    ] }).historyBrowserEntries[0]
    assert.match(entry.tooltip, /C:\\project/)
    assert.doesNotMatch(entry.tooltip, /later command|run me/)
  }
})

test('terminal browser rows label only unusual states and keep the folder in the tooltip', () => {
  const ownShell = { id: 'own', cwd: 'C:\\project', openedBy: 'user', takeoverState: 'user_takeover', createdAt: 1790898790000 }
  const aiShell = { id: 'ai', cwd: 'C:\\project', openedBy: 'model', takeoverState: 'user_takeover', createdAt: 1790898790000 }
  const { currentThreadBrowserEntries, otherLiveBrowserEntries, historyBrowserEntries } = buildBrowserSessionEntries({
    locale: 'en',
    activeThreadId: 'current',
    threads: [{ id: 'current', title: 'Current conversation' }, { id: 'other', title: 'Other conversation' }],
    sessions: [{ ...ownShell, id: 'other-session', threadId: 'other' }],
    tabs: [
      { id: 'own', kind: 'session', label: 'project (cmd) - 1', session: { ...ownShell, threadId: 'current' } },
      { id: 'ai', kind: 'session', label: 'project (cmd) - 2', session: aiShell },
    ],
    archivedSessions: [
      { sessionId: 'done', cwd: 'C:\\project', status: 'ended', openedAt: 1790898790000, metadata: { firstCommand: 'npm test' } },
      { sessionId: 'broken', cwd: 'C:\\project', status: 'failed', openedAt: 1790898795000 },
    ],
  })
  const [own, ai] = currentThreadBrowserEntries
  assert.equal(own.stateLabel, '')
  assert.equal(own.detail, '')
  assert.match(own.tooltip, /C:\\project/)
  assert.notEqual(ai.stateLabel, '')
  assert.equal(historyBrowserEntries[0].stateLabel, '')
  assert.equal(historyBrowserEntries[1].stateLabel, 'Failed')
  for (const entry of [...currentThreadBrowserEntries, ...otherLiveBrowserEntries, ...historyBrowserEntries]) {
    assert.equal(entry.detail, '', `${entry.section}: only name and start time are visible`)
    assert.match(entry.tooltip, /C:\\project/)
    assert.match(entry.tooltip, /2026/)
  }
  assert.match(otherLiveBrowserEntries[0].tooltip, /Other conversation/)
  assert.match(own.tooltip, /Current conversation/)
  assert.match(historyBrowserEntries[0].tooltip, /npm test/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-precall-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareProviderDispatchContext } = await import('../../src/main/api-clients/provider-dispatch-context.mjs')
const { prepareLocalDispatchHistory } = await import('../../src/main/chat/dispatch-envelope-precall.mjs')
const { browserContextMessage } = await import('../../src/main/chat/continuity/browser-runtime-context.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('an open browser does not fail a request over the limit before compaction can run; the dispatch still checks it', async () => {
  const root = path.join(scratch, 'project')
  fs.mkdirSync(root)
  const { activeThread: { id: threadId } } = registerProject(root)
  const contextBudget = { modelWindowTokens: 3000, outputReserveTokens: 500 }
  const history = () => [{ role: 'system', content: 'Fixture.' },
    browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'Notice', origin: 'http://127.0.0.1:8765', active: true, state: 'loaded' }] }),
    { role: 'user', content: 'Read every file. ' + 'word '.repeat(4000), addomHistory: { turnId: 'turn' } }]
  const rows = history()
  await prepareLocalDispatchHistory(rows, { providerId: 'openai', model: 'fixture', authMethod: 'api_key', activeToolDefinitions: {},
    destinationContextBudget: contextBudget, activeThreadId: threadId, activeTurnId: 'turn' })
  assert.ok(rows.some(row => row.addomContext?.kind === 'browser_runtime_state'))
  assert.throws(() => prepareProviderDispatchContext('openai', history(), { model: 'fixture', tools: {}, contextBudget,
    requestContext: { threadId, turnId: 'turn' } }), error => error.contextCompaction?.reason === 'recent_context_exceeds_window')
})

test('the browser guard counts what is sent, not host fields or the full length of encrypted reasoning', async () => {
  const root = path.join(scratch, 'project-sent')
  fs.mkdirSync(root)
  const { activeThread: { id: threadId } } = registerProject(root)
  const contextBudget = { modelWindowTokens: 3000, outputReserveTokens: 500 }
  const encrypted = 'e'.repeat(12_000)
  const rows = [{ role: 'system', content: 'Fixture.' },
    browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'Notice', origin: 'http://127.0.0.1:8765', active: true, state: 'loaded' }] }),
    { role: 'user', content: 'Summary.', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'host copy '.repeat(1200) } },
    { role: 'assistant', content: [{ type: 'reasoning', text: '', providerOptions: { openai: { itemId: 'r1', reasoningEncryptedContent: encrypted } } }, { type: 'text', text: 'Done.' }] },
    { role: 'user', content: 'Continue.', addomHistory: { turnId: 'turn' } }]
  assert.doesNotThrow(() => prepareProviderDispatchContext('openai', rows, { model: 'fixture', tools: {}, contextBudget,
    requestContext: { threadId, turnId: 'turn' } }))
})

test('after a compaction inside the turn, the browser state goes before the checkpoint message, not after the latest tool output', async () => {
  const { placeBrowserContext } = await import('../../src/main/chat/continuity/browser-runtime-context.mjs')
  const block = browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'Notice', origin: 'http://127.0.0.1:8765', active: true, state: 'loaded' }] })
  const rows = [{ role: 'system', content: 'Fixture.' },
    { role: 'user', content: '<earlier-conversation>…</earlier-conversation>', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'Read files 1-5.' } },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'f6.txt' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'six' } }] }]
  const placed = placeBrowserContext(rows, [{ turnId: 'turn', block }], 'turn')
  assert.equal(placed.length, rows.length + 1)
  assert.equal(placed[1], block, 'right before the checkpoint message')
  assert.equal(placed.at(-1).role, 'tool', 'the latest row is still the tool output')
})

test('a job or helper notice is never taken for the request the browser state goes before', async () => {
  const { placeBrowserContext } = await import('../../src/main/chat/continuity/browser-runtime-context.mjs')
  const block = browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'Notice', origin: 'http://127.0.0.1:8765', active: true, state: 'loaded' }] })
  const notice = { role: 'user', content: '[ADDOM notice, not a message from the user: background helpers you started have ended]\nDone.',
    addomHistory: { kind: 'application_notice', backgroundJobIds: ['del_1'], turnId: 'helpers-end:del_1', sourceEventId: 9 } }
  const rows = [{ role: 'system', content: 'Fixture.' },
    { role: 'user', content: '<earlier-conversation>…</earlier-conversation>', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'Read files 1-5.' } },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'f6.txt' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'six' } }] },
    notice]
  const placed = placeBrowserContext(rows, [{ turnId: 'turn', block }], 'turn')
  assert.equal(placed[1], block, 'before the checkpoint message, as with no request in the input')
  assert.equal(placed.at(-1), notice)
})

test('a wake turn opener anchors its own snapshot without overwriting earlier turns or pre-checkpoint snapshots', async () => {
  const { placeBrowserContext } = await import('../../src/main/chat/continuity/browser-runtime-context.mjs')
  const { markWakeTurnOpener } = await import('../../src/common/chat/turn-user-message.mjs')
  const block1 = browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'T1', origin: 'http://127.0.0.1:8001', active: true, state: 'loaded' }] })
  const block2 = browserContextMessage({ version: 1, state: 'open', tabs: [{ id: 1, title: 'T2', origin: 'http://127.0.0.1:8002', active: true, state: 'loaded' }] })
  const checkpoint = { role: 'user', content: '<earlier-conversation>checkpoint</earlier-conversation>', addomContext: { kind: 'checkpoint_summary', version: 1 } }
  const wakeOpener = markWakeTurnOpener({ role: 'user', content: '[ADDOM notice] helpers finished', addomHistory: { turnId: 'wake-2' } }, 'helpers_finished')
  const rows = [
    { role: 'system', content: 'Fixture.' },
    { role: 'user', content: 'Turn 1', addomHistory: { turnId: 't1' } },
    { role: 'assistant', content: 'Working.' },
    wakeOpener,
  ]
  const placedWake = placeBrowserContext(rows, [{ turnId: 't1', block: block1 }, { turnId: 'wake-2', block: block2 }], 'wake-2')
  assert.equal(placedWake[1], block1, 'Turn 1 snapshot stays before Turn 1')
  assert.equal(placedWake[4], block2, 'wake turn snapshot goes before the wake opener')
  assert.equal(placedWake[5], wakeOpener)

  // Non-wake unmatched notice turn after compaction must neither overwrite Turn 1 nor replace the checkpoint snapshot.
  const compactedRows = [
    { role: 'system', content: 'Fixture.' },
    checkpoint,
    { role: 'user', content: 'Turn 1', addomHistory: { turnId: 't1' } },
    { role: 'assistant', content: 'Done.' },
    { role: 'user', content: '[ADDOM notice] stray notice', addomHistory: { kind: 'application_notice', turnId: 'notice-3' } },
  ]
  const compactedSnap = { turnId: 't0', block: block1, beforeCheckpoint: checkpoint.content }
  const placedNotice = placeBrowserContext(compactedRows, [compactedSnap, { turnId: 't1', block: block1 }, { turnId: 'notice-3', block: block2 }], 'notice-3')
  assert.equal(placedNotice[1], block1, 'pre-checkpoint snapshot stays anchored before checkpoint')
  assert.equal(placedNotice[3], block1, 'Turn 1 snapshot is not overwritten by unmatched notice turn')
  assert.equal(placedNotice.includes(block2), false, 'unmatched notice does not overwrite earlier snapshots')
})

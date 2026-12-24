import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compactHistoryForContextWindow as runCompaction } from '../../src/main/chat/context-compaction.mjs'
import { applyLocalCompactionHistory, buildLocalHistorySummary } from '../../src/main/chat/local-compaction-history.mjs'
import { hydrateHistoryAttachmentsForModel } from '../../src/main/chat/chat-attachment-parts.mjs'

const row = (role, content, turnId = 'old') => ({ role, content, addomHistory: { turnId } })
const call = id => ({ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.js` } })
const result = id => row('tool', [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: `${id} result` } }])
const batch = [row('user', 'x'.repeat(10000)), row('assistant', [call('a'), call('b')]), result('a'), result('b'), row('assistant', 'Done.')]
// The stored checkpoint replays as the user-role checkpoint message.
const checkpoint = text => ({ role: 'user', content: text, addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: text } })
const covering = (messages, text) => buildLocalHistorySummary({ removedMessages: messages, history: [checkpoint(text)] })
const tail = [row('user', 'Next.', 'later1'), row('assistant', 'OK.', 'later1'), row('user', 'Again.', 'later2'), row('assistant', 'OK.', 'later2')]

function assertCompleteBatches(history) {
  const calls = new Set()
  for (const message of history) for (const part of Array.isArray(message.content) ? message.content : []) {
    if (part.type === 'tool-call') calls.add(part.toolCallId)
    if (part.type === 'tool-result') assert.ok(calls.has(part.toolCallId), `orphan result ${part.toolCallId}`)
  }
}

test('manual local compaction retains parallel call/result batches atomically at the recent-history boundary', async () => {
  for (const leading of [[], [row('user', 'Earlier.', 'prior'), row('assistant', 'OK.', 'prior')]]) {
    const history = [...leading, ...batch, ...tail]
    const compacted = await compactHistoryForContextWindow(history, { modelLimit: 100000, force: true })
    assertCompleteBatches(compacted.history)
    if (compacted.compacted) {
      const restored = applyLocalCompactionHistory(history, [{ kind: 'context_compacted', meta: { localHistorySummary: buildLocalHistorySummary(compacted) } }])
      assert.deepEqual(restored, compacted.history)
    }
  }
})

test('a persisted tool boundary identifies its exact result rather than a later result in the same turn', () => {
  const history = [...batch, ...tail]
  const summary = covering(history.slice(0, 3), 'Earlier result a.')
  const restored = applyLocalCompactionHistory(history, [{ kind: 'context_compacted', meta: { localHistorySummary: summary } }])
  assert.deepEqual(restored, [checkpoint('Earlier result a.'), ...history.slice(3)])
})

test('summary boundaries survive attachment hydration and tool-output pruning on reload', async () => {
  const user = row('user', [{ type: 'text', text: 'Read this.' },
    { type: 'file', mediaType: 'text/plain', filename: 'note.txt', data: Buffer.from('Attached note.').toString('base64') }])
  const hydrated = await hydrateHistoryAttachmentsForModel([user])
  const summary = covering(hydrated, 'Read attached note.')
  assert.deepEqual(applyLocalCompactionHistory([user, ...tail], [{ kind: 'context_compacted', meta: { localHistorySummary: summary } }]),
    [checkpoint('Read attached note.'), ...tail])
  const changed = { ...result('a'), content: [{ ...result('a').content[0], output: { type: 'text', value: '[Pruned result]' } }] }
  const toolSummary = covering([changed], 'Result a summarized.')
  assert.deepEqual(applyLocalCompactionHistory([result('a'), result('b')], [{ kind: 'context_compacted', meta: { localHistorySummary: toolSummary } }]),
    [checkpoint('Result a summarized.'), result('b')])
})

const compactHistoryForContextWindow = (history, options) => runCompaction(history, { ...summaryFixtureOptions, ...options })

test.beforeEach(installSummaryFixture)
test.afterEach(resetSummaryFixture)

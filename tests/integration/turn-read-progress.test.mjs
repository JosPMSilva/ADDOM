// A file read only in part keeps its position through a compaction. ADDOM tracks the turn's partial
// reads from its own tool results and states them in the Turn State block. These tests drive the
// real tools and the real result recorder.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-progress-profile-'))
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { readFile } = await import('../../src/main/tools/file-tools.mjs')
const { readToolResult } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { createTurnStateRenderer, TURN_STATE_END_MARKER } = await import('../../src/main/chat/turn-state-block.mjs')
const { listUnfinishedReads, renderUnfinishedReads, READ_STATUS_HEADER,
  resetTurnReadProgressForTests } = await import('../../src/main/chat/turn-read-progress.mjs')
const { appendTurnStateMessage, recordChainTurnState, __resetChainTurnStatesForTests } =
  await import('../../src/main/api-clients/provider-turn-state.mjs')

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-progress-project-'))
const LINES = 1200
fs.writeFileSync(path.join(project, 'ledger.md'), Array.from({ length: LINES }, (_, i) => `row ${i + 1}`).join('\n'))
const big = 'first evidence\n' + 'bounded evidence '.repeat(12000) + '\nlast evidence'
fs.writeFileSync(path.join(project, 'big.log'), big)
test.after(() => { closeDb(); fs.rmSync(project, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }) })
test.beforeEach(() => resetTurnReadProgressForTests())

// The recorder every route uses for a tool result, with the real result budget.
function recordResult({ threadId = 'thread-1', turnId = 'turn-1', name, input, result, isError = false, writeArtifactMeta = null }) {
  const turnToolResults = []
  recordToolStepOutcome({ turnToolResults, history: [], send: () => {}, persistTimelineEvent: () => {}, buildToolResultMessage,
    trimText: value => String(value ?? ''), extractRunCommandMeta: () => ({}), tc: { id: `call_${Math.random()}`, name },
    toolInput: input, toolEventInput: input, result, isError, decision: 'approved', threadId, turnId, projectFolder: project, writeArtifactMeta,
    providerId: 'deepseek', model: 'deepseek-chat' })
  return turnToolResults[0]
}

async function readRange(start, end = null, ids = {}) {
  const input = end == null ? { path: 'ledger.md', start_line: start } : { path: 'ledger.md', start_line: start, end_line: end }
  return recordResult({ ...ids, name: 'read_file', input, result: await readFile(project, input) })
}

test('a range read cut short is listed with the next unread line, and drops off once the file is read to its end', async () => {
  // Defaulted end_line caps at 250 lines with a continuation footer, so Turn State tracks it.
  await readRange(1)
  assert.deepEqual(listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }).map(e => [e.label, e.covered, e.next + 1]),
    [['ledger.md', '1-250', 251]])
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }), `${READ_STATUS_HEADER}\n- ledger.md: shown in part.`)
  await readRange(251, 750)
  assert.equal(listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })[0].next + 1, 751)
  await readRange(751, 1200)
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }), '')
})

test('a gap in the middle is the next unread line, and another turn or thread sees nothing', async () => {
  await readRange(1)
  await readRange(801, 1200)
  const [entry] = listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
  assert.equal(entry.covered, '1-250, 801-1200')
  assert.equal(entry.next + 1, 251)
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-2' }), '')
  assert.equal(renderUnfinishedReads({ threadId: 'thread-2', turnId: 'turn-1' }), '')
})

test('a read_file cut by the result budget, then paged with read_tool_result, keeps the char offset under the file name', async () => {
  const first = recordResult({ name: 'read_file', input: { path: 'big.log' }, result: big })
  assert.equal(first.toolResultBudget?.truncated, true, 'the fixture must exceed the route budget')
  const handle = first.toolResultBudget.persistedOutputHandle
  assert.ok(handle)
  let [entry] = listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
  assert.equal(entry.label, 'big.log')
  assert.equal(entry.unit, 'char')
  assert.ok(entry.next > 0 && entry.next < big.length)
  assert.equal(entry.next, Number(first.resultForModel.match(/Continue with read_tool_result, handle "[^"]+", offset (\d+)/)?.[1]), 'the same offset the model is told')
  assert.ok(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }).includes('- big.log: shown in part.'))
  // Page the rest through the real read-back tool.
  for (let offset = entry.next; offset < big.length; offset += 12000) {
    const input = { handle, offset, max_chars: 12000 }
    recordResult({ name: 'read_tool_result', input, result: await readToolResult(project, input, { threadId: 'thread-1', turnId: 'turn-1' }) })
    ;[entry] = listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
    if (entry) assert.equal(entry.label, 'big.log')
  }
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }), '')
})

test('a whole read_file finishes an earlier partial range of the same file; errors change nothing', async () => {
  await readRange(1)
  recordResult({ name: 'read_file', input: { path: 'ledger.md', start_line: 251, end_line: 600 }, result: 'Tool error: denied', isError: true })
  assert.equal(listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })[0].covered, '1-250')
  recordResult({ name: 'read_file', input: { path: 'ledger.md' }, result: fs.readFileSync(path.join(project, 'ledger.md'), 'utf8') })
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }), '')
})

test('channel 1: the Turn State block lists the unfinished reads inside its markers, and drops them when done', async () => {
  const render = createTurnStateRenderer(project, { threadId: 'thread-1', turnId: 'turn-1', mode: 'execute' })
  assert.ok(!render().includes(READ_STATUS_HEADER))
  await readRange(1)
  const block = render()
  const reads = block.indexOf(READ_STATUS_HEADER)
  assert.ok(reads > 0 && reads < block.lastIndexOf(TURN_STATE_END_MARKER), block)
  assert.match(block, /- ledger\.md: shown in part\./)
  assert.ok(block.endsWith(TURN_STATE_END_MARKER))
  await readRange(251, 750)
  await readRange(751, 1200)
  assert.ok(!render().includes(READ_STATUS_HEADER))
})

test('the list is capped and names how many more are unfinished', async () => {
  for (let i = 0; i < 7; i++) {
    const name = `part-${i}.md`
    fs.writeFileSync(path.join(project, name), Array.from({ length: 300 }, (_, n) => `line ${n}`).join('\n'))
    const input = { path: name, start_line: 1 }
    recordResult({ name: 'read_file', input, result: await readFile(project, input) })
  }
  const text = renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
  assert.equal(text.split('\n').filter(line => line.startsWith('- part-')).length, 5)
  assert.match(text, /- and 2 more\./)
  assert.deepEqual(text.split('\n').slice(1, 6), [2, 3, 4, 5, 6].map(i => `- part-${i}.md: shown in part.`), 'the newest five, by name')
})

test('one file however its path is spelled; a change by the write tools drops what was shown of it', async () => {
  await readRange(1)
  const input = { path: './ledger.md', start_line: 251, end_line: 600 }
  recordResult({ name: 'read_file', input, result: await readFile(project, input) })
  const entries = listUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
  assert.equal(entries.length, 1, JSON.stringify(entries))
  assert.equal(entries[0].covered, '1-600')
  recordResult({ name: 'edit_file', input: { path: 'ledger.md' }, result: 'Edited.', writeArtifactMeta: { filePath: path.join(project, 'ledger.md') } })
  assert.equal(renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' }), '', 'coverage of old bytes is never reported as current')
})

test('the status states what was shown and gives no instruction', async () => {
  await readRange(1)
  const first = recordResult({ name: 'read_file', input: { path: 'big.log' }, result: big })
  assert.ok(first.toolResultBudget?.truncated)
  const text = renderUnfinishedReads({ threadId: 'thread-1', turnId: 'turn-1' })
  assert.match(text, /^Read status \(from ADDOM\)/)
  assert.doesNotMatch(text, /\b(continue|read the rest|must|should|unfinished|call|use)\b/i)
})

// A request that continues a stored OpenAI chain stores each changed Turn State again. With file
// names only, 50 continuation reads of one file store the block twice (no read, then one file in
// part), not 50 times.
test('on a stored OpenAI chain, 50 continuation reads store the Turn State at most twice', async () => {
  __resetChainTurnStatesForTests()
  const lines = 50 * 250
  fs.writeFileSync(path.join(project, 'long.md'), Array.from({ length: lines }, (_, i) => `entry ${i + 1}`).join('\n'))
  const countStored = async () => {
    resetTurnReadProgressForTests(); __resetChainTurnStatesForTests()
    const render = createTurnStateRenderer(project, { threadId: 'thread-1', turnId: 'turn-1', mode: 'execute' })
    let stored = 0, previousResponseId = ''
    for (let round = 0; round < 50; round++) {
      const text = render()
      const sent = appendTurnStateMessage([{ role: 'user', content: 'go' }], text, 'openai', previousResponseId ? { previousResponseId } : null)
      if (previousResponseId && sent.length > 1) stored += 1
      previousResponseId = `resp_${round}`
      recordChainTurnState(text, { responseId: previousResponseId })
      const input = { path: 'long.md', start_line: round * 250 + 1 }
      if (round < 49) recordResult({ name: 'read_file', input, result: await readFile(project, input) })
    }
    return stored
  }
  assert.ok(await countStored() <= 2, 'file names only')
})

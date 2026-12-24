import test from 'node:test'
import assert from 'node:assert/strict'
import { appendTurnStateMessage, keptTurnStateText, withRenderedTurnState, __resetChainTurnStatesForTests, __simulateTurnStateProcessRestartForTests }
  from '../../src/main/api-clients/provider-turn-state.mjs'

// An OpenAI turn with no response chain replays the whole request each step, and the prompt
// cache is read only at message boundaries. Each Turn State copy stays after the row it followed.
const context = { threadId: 'thread', turnId: 'turn' }
const opener = { role: 'user', content: 'Read the three files.' }
const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.js` } }] })
const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: id } }] })
const state = text => ({ role: 'developer', content: text })
const send = (rows, text, changeKey = text, requestContext = context, openAIContext = null) =>
  appendTurnStateMessage(rows, text, 'openai', openAIContext, { requestContext: { ...requestContext, turnStateChangeKey: changeKey }, record: true })
const isPrefix = (before, after) => assert.deepEqual(after.slice(0, before.length), before, 'the next request only appends')

test('an unchanged Turn State stays after the row it followed, and later steps follow it', () => {
  __resetChainTurnStatesForTests()
  const first = send([opener], 'Mode: execute.')
  assert.deepEqual(first, [opener, state('Mode: execute.')])
  const second = send([opener, call('a'), result('a')], 'Mode: execute.')
  assert.deepEqual(second, [opener, state('Mode: execute.'), call('a'), result('a')])
  isPrefix(first, second)
  const third = send([opener, call('a'), result('a'), call('b'), result('b')], 'Mode: execute.')
  isPrefix(second, third)
  assert.equal(third.filter(row => row.role === 'developer').length, 1)
})

test('a change that needs a copy appends one, and the earlier copy stays in place', () => {
  __resetChainTurnStatesForTests()
  const first = send([opener], 'Mode: execute.\nHelpers: one running.', 'helpers running')
  const second = send([opener, call('a'), result('a')], 'Mode: execute.\nHelpers: one finished.', 'helpers finished')
  isPrefix(first, second)
  assert.deepEqual(second.slice(-1), [state('Mode: execute.\nHelpers: one finished.')])
  assert.equal(second.filter(row => row.role === 'developer').length, 2)
})

test('a task list or read progress change alone adds no copy', () => {
  __resetChainTurnStatesForTests()
  const first = send([opener], 'Mode: execute.\nTasks: [ ] read a.js', 'mode only')
  const second = send([opener, call('a'), result('a')], 'Mode: execute.\nTasks: [x] read a.js', 'mode only')
  isPrefix(first, second)
  assert.deepEqual(second.filter(row => row.role === 'developer'), [state('Mode: execute.\nTasks: [ ] read a.js')])
  assert.equal(keptTurnStateText(context), 'Mode: execute.\nTasks: [ ] read a.js')
})

test('a missing row (a compaction or rewind) starts over with one copy at the end', () => {
  __resetChainTurnStatesForTests()
  send([opener, call('a'), result('a')], 'Mode: execute.')
  const summary = { role: 'user', content: 'Summary of the earlier work.' }
  const after = send([summary, call('b'), result('b')], 'Mode: execute.')
  assert.deepEqual(after, [summary, call('b'), result('b'), state('Mode: execute.')])
  const next = send([summary, call('b'), result('b'), call('c'), result('c')], 'Mode: execute.')
  isPrefix(after, next)
})

test('placing without recording leaves the copies as they are, and a resend gives the same request', () => {
  __resetChainTurnStatesForTests()
  send([opener], 'Mode: execute.')
  const rows = [opener, call('a'), result('a')]
  const measured = appendTurnStateMessage(rows, 'Mode: plan.', 'openai', null, { requestContext: { ...context, turnStateChangeKey: 'plan' } })
  assert.equal(measured.at(-1).content, 'Mode: plan.')
  assert.equal(keptTurnStateText(context), 'Mode: execute.', 'a measurement records nothing')
  const sent = send(rows, 'Mode: plan.', 'plan')
  assert.deepEqual(sent, measured, 'the measured request is the one sent')
  assert.deepEqual(send(rows, 'Mode: plan.', 'plan'), sent, 'a retry sends the same request')
})

test('turns and threads keep their own copies; a request without a turn id or with a chain is unchanged', () => {
  __resetChainTurnStatesForTests()
  send([opener], 'Mode: execute.')
  const other = send([opener, call('a'), result('a')], 'Mode: execute.', 'Mode: execute.', { threadId: 'thread', turnId: 'next' })
  assert.deepEqual(other.at(-1), state('Mode: execute.'), 'a new turn starts with its own copy at the end')
  const rows = [opener, call('a'), result('a')]
  assert.deepEqual(send(rows, 'Mode: execute.', 'Mode: execute.', { threadId: 'thread' }), [...rows, state('Mode: execute.')])
  assert.deepEqual(send(rows, 'Mode: execute.', 'Mode: execute.', context, { previousResponseId: 'resp_1' }), [...rows, state('Mode: execute.')])
  const deepseek = { threadId: 'deepseek-thread', turnId: 'turn' }
  appendTurnStateMessage([opener], 'Mode: execute.', 'deepseek', null, { requestContext: deepseek, record: true })
  assert.deepEqual(appendTurnStateMessage(rows, 'Mode: execute.', 'deepseek', null, { requestContext: deepseek, record: true }),
    [{ role: 'user', content: [{ type: 'text', text: opener.content }, { type: 'text', text: 'Mode: execute.' }] }, call('a'), result('a')],
    'chainless routes keep their copy too, joined to the user row it follows')
  assert.equal(keptTurnStateText(deepseek), 'Mode: execute.')
})

test('the rendered request context carries the part of the state that needs a new copy', () => {
  const render = () => 'Mode: execute.\nTasks: one'
  render.lastChangeKey = 'Mode: execute.'
  const options = withRenderedTurnState({ renderTurnState: render, requestContext: { threadId: 'thread' } })
  assert.equal(options.requestContext.turnState, 'Mode: execute.\nTasks: one')
  assert.equal(options.requestContext.turnStateChangeKey, 'Mode: execute.')
})

test('a new checkpoint starts over: copies placed before it are dropped, even when their row survived', () => {
  __resetChainTurnStatesForTests()
  const withEpoch = (rows, text, epoch) => appendTurnStateMessage(rows, text, 'openai', null,
    { requestContext: { ...context, turnStateChangeKey: 'same', turnStateEpoch: epoch }, record: true })
  withEpoch([opener], 'Tasks: [ ] a', 'ckpt_1')
  const summary = { role: 'user', content: 'Summary of the work so far.' }
  // The compaction kept the opener, before the checkpoint message.
  const after = withEpoch([opener, summary, call('b'), result('b')], 'Tasks: [x] a', 'ckpt_2')
  assert.deepEqual(after, [opener, summary, call('b'), result('b'), state('Tasks: [x] a')], 'one fresh copy, none before the summary')
  const next = withEpoch([opener, summary, call('b'), result('b'), call('c'), result('c')], 'Tasks: [x] a', 'ckpt_2')
  isPrefix(after, next)
  assert.equal(keptTurnStateText(context), 'Tasks: [x] a')
})

test('the rendered request context carries the checkpoint epoch', () => {
  const render = () => 'Mode: execute.'
  render.lastChangeKey = 'Mode: execute.'
  render.lastEpoch = 'ckpt_9'
  assert.equal(withRenderedTurnState({ renderTurnState: render, requestContext: {} }).requestContext.turnStateEpoch, 'ckpt_9')
})

test('a Turn State copy never anchors inside the leading instruction block', () => {
  __resetChainTurnStatesForTests()
  const system = { role: 'system', content: 'Stable prompt' }
  const note = { role: 'developer', content: 'Runtime note' }
  // First request ends with a trailing developer row, so the Turn State anchors on it.
  const first = send([system, opener, note], 'Mode: execute.')
  assert.deepEqual(first, [system, opener, note, state('Mode: execute.')])
  // Even if that developer row ever appeared before the first non-instruction message,
  // Turn State resets to the end instead of placing itself inside leading instructions.
  const reordered = send([note, system, opener, call('a'), result('a')], 'Mode: execute.')
  assert.deepEqual(reordered, [note, system, opener, call('a'), result('a'), state('Mode: execute.')])
})

test('a follow-up turn preserves prior-turn Turn State anchors for cache prefix reuse and appends a fresh copy', () => {
  __resetChainTurnStatesForTests()
  const turn1 = { threadId: 'helper-thread', turnId: 'turn-1' }
  const turn2 = { threadId: 'helper-thread', turnId: 'turn-2' }
  const answer1 = { role: 'assistant', content: 'Checked a.js.' }
  const followup = { role: 'user', content: 'Now check b.js too.' }

  const t1r1 = send([opener], 'Mode: execute.\nTasks: step 1', 'exec', turn1)
  const t1r2 = send([opener, call('a'), result('a')], 'Mode: execute.\nTasks: step 1', 'exec', turn1)
  isPrefix(t1r1, t1r2)

  // Turn 2 replays Turn 1 (even if opener is normalized as a text-part array) plus the new user prompt.
  const replayedOpener = { role: 'user', content: [{ type: 'text', text: opener.content }] }
  const t2r1 = send([replayedOpener, call('a'), result('a'), answer1, followup], 'Mode: execute.\nTasks: step 2', 'exec', turn2)
  assert.deepEqual(
    t2r1.slice(0, t1r2.length),
    [replayedOpener, state('Mode: execute.\nTasks: step 1'), call('a'), result('a')],
    'Turn 1 developer Turn State stays in its original slot so the cached prefix does not shift',
  )
  assert.deepEqual(t2r1.at(-1), state('Mode: execute.\nTasks: step 2'), 'Turn 2 still appends its own fresh Turn State at the end')

  const t2r2 = send([replayedOpener, call('a'), result('a'), answer1, followup, call('b'), result('b')], 'Mode: execute.\nTasks: step 2', 'exec', turn2)
  isPrefix(t2r1, t2r2)
  assert.equal(t2r2.filter(row => row.role === 'developer').length, 2)

  // A separate thread never shares copies with helper-thread.
  const otherThread = send([opener, call('a'), result('a')], 'Mode: execute.', 'exec', { threadId: 'other-thread', turnId: 'turn-1' })
  assert.deepEqual(otherThread, [opener, call('a'), result('a'), state('Mode: execute.')])
})

test('identical user messages in consecutive follow-up turns anchor each Turn State copy to its own occurrence', () => {
  __resetChainTurnStatesForTests()
  const dupDump = { role: 'user', content: 'Dump payload repeated verbatim across two follow-ups.' }
  const ans1 = { role: 'assistant', content: 'Received first dump.' }
  const ans2 = { role: 'assistant', content: 'Received second dump.' }
  const nextPrompt = { role: 'user', content: 'Now summarize both dumps.' }

  const s14 = send([dupDump], 'Mode: execute.', 'exec', { threadId: 'helper-dup', turnId: 's14' })
  assert.deepEqual(s14, [dupDump, state('Mode: execute.')])

  const s15 = send([dupDump, ans1, dupDump], 'Mode: execute.', 'exec', { threadId: 'helper-dup', turnId: 's15' })
  isPrefix(s14, s15)
  assert.deepEqual(s15, [dupDump, state('Mode: execute.'), ans1, dupDump, state('Mode: execute.')])

  const s16 = send([dupDump, ans1, dupDump, ans2, nextPrompt], 'Mode: execute.', 'exec', { threadId: 'helper-dup', turnId: 's16' })
  isPrefix(s15, s16)
  assert.deepEqual(s16, [
    dupDump, state('Mode: execute.'),
    ans1,
    dupDump, state('Mode: execute.'),
    ans2,
    nextPrompt, state('Mode: execute.'),
  ])
})

test('anchored Turn State copies survive a process restart for follow-ups and forked compaction replay', () => {
  __resetChainTurnStatesForTests()
  const summary = { role: 'user', content: '<checkpoint_summary>Epoch 1 summary</checkpoint_summary>' }
  const ans1 = { role: 'assistant', content: 'Finished step 1.' }
  const followup = { role: 'user', content: 'Continue with step 2.' }
  const baseCtx = { threadId: 'restart-ds', turnId: 'turn-1', turnStateEpoch: 'ckpt_5', turnStateChangeKey: 'exec' }

  const beforeRestart = appendTurnStateMessage([summary, call('a'), result('a')], 'Mode: execute.\nState A', 'deepseek', null,
    { requestContext: baseCtx, record: true })
  const beforeRestartRound2 = appendTurnStateMessage([summary, call('a'), result('a'), ans1, followup], 'Mode: execute.\nState B', 'deepseek', null,
    { requestContext: { ...baseCtx, turnId: 'turn-2' }, record: true })
  assert.deepEqual(beforeRestartRound2.slice(0, beforeRestart.length), beforeRestart)

  // Simulate an Electron app restart wiping in-memory Maps.
  __simulateTurnStateProcessRestartForTests()

  // 1) Forked compaction replay after restart restores the exact anchored Turn State copies.
  const forkInstruction = { role: 'user', content: 'Summarize conversation so far.' }
  const replayed = appendTurnStateMessage([summary, call('a'), result('a'), ans1, followup, forkInstruction], '', 'deepseek', null,
    { requestContext: { ...baseCtx, turnId: 'turn-2', turnStateReplay: true } })
  assert.deepEqual(replayed.slice(0, beforeRestart.length), beforeRestart,
    'forked compaction replay keeps the pre-restart Turn State copy on the checkpoint message')
  assert.equal(replayed.filter(row => JSON.stringify(row).includes('State B')).length, 1,
    'forked compaction replay keeps the second Turn State copy on the follow-up message')

  // 2) Next follow-up turn after restart preserves both prior copies and appends its own fresh copy.
  const ans2 = { role: 'assistant', content: 'Finished step 2.' }
  const followup3 = { role: 'user', content: 'Now run step 3.' }
  const afterRestart = appendTurnStateMessage(
    [summary, call('a'), result('a'), ans1, followup, ans2, followup3],
    'Mode: execute.\nState C',
    'deepseek',
    null,
    { requestContext: { ...baseCtx, turnId: 'turn-3' }, record: true },
  )
  assert.deepEqual(afterRestart.slice(0, beforeRestartRound2.length), beforeRestartRound2,
    'post-restart follow-up preserves byte-identical prefix through earlier Turn State copies')
  assert.equal(JSON.stringify(afterRestart.at(-1)).includes('State C'), true,
    'post-restart follow-up appends fresh Turn State copy at the end')
  assert.equal(keptTurnStateText({ threadId: 'restart-ds', turnId: 'turn-3', turnStateEpoch: 'ckpt_5' }).includes('State A'), true)
})

test('when a later anchored row disappears, surviving earlier Turn State copies stay in place for cache reuse', () => {
  __resetChainTurnStatesForTests()
  const summary = { role: 'user', content: 'Summary of earlier turns.' }
  const ans1 = { role: 'assistant', content: 'Checked a.js.' }
  const prunedUser = { role: 'user', content: 'Temporary abandoned branch.' }
  const replacementUser = { role: 'user', content: 'New direction after retry.' }
  const t1 = { threadId: 'partial-prefix', turnId: 'turn-1', turnStateEpoch: 'ckpt_2', turnStateChangeKey: 'exec' }
  const t2 = { threadId: 'partial-prefix', turnId: 'turn-2', turnStateEpoch: 'ckpt_2', turnStateChangeKey: 'exec' }
  const t3 = { threadId: 'partial-prefix', turnId: 'turn-3', turnStateEpoch: 'ckpt_2', turnStateChangeKey: 'exec' }

  const r1 = send([summary, call('a'), result('a')], 'Mode: execute.\nCopy 1', 'exec', t1)
  send([summary, call('a'), result('a'), ans1, prunedUser], 'Mode: execute.\nCopy 2', 'exec', t2)

  // Suppose prunedUser was dropped/replaced while summary + a survived.
  const r3 = send([summary, call('a'), result('a'), ans1, replacementUser], 'Mode: execute.\nCopy 3', 'exec', t3)
  assert.deepEqual(r3.slice(0, r1.length), r1, 'surviving prefix retains Copy 1 in its exact original slot')
  assert.deepEqual(r3.at(-1), state('Mode: execute.\nCopy 3'), 'a fresh copy is appended at the new tail')
  assert.equal(r3.filter(row => row.role === 'developer').length, 2, 'dropped Copy 2 is not duplicated')
})

test('Turn State ledger persistence skips writes on unchanged rounds and flushes changed entries cleanly', async () => {
  const { savePersistedTurnStateLedger, flushPersistedTurnStateLedgersSync, loadPersistedTurnStateLedger }
    = await import('../../src/main/api-clients/provider-turn-state-store.mjs')
  __resetChainTurnStatesForTests()
  const ledger = {
    epoch: 'ckpt_1',
    provider: 'deepseek',
    copies: [{ anchor: 'user|abc', occurrence: 0, text: 'Mode: execute.', changeKey: 'exec', turnId: 't1' }],
  }
  assert.equal(savePersistedTurnStateLedger('change-only-thread', ledger), true, 'first write persists')
  assert.equal(savePersistedTurnStateLedger('change-only-thread', ledger), false, 'identical ledger skips disk I/O')
  const updated = {
    ...ledger,
    copies: [...ledger.copies, { anchor: 'tool|def', occurrence: 0, text: 'Mode: execute.\nUpdated', changeKey: 'exec2', turnId: 't2' }],
  }
  assert.equal(savePersistedTurnStateLedger('change-only-thread', updated), true, 'changed ledger schedules write')
  flushPersistedTurnStateLedgersSync()
  __simulateTurnStateProcessRestartForTests()
  const reloaded = loadPersistedTurnStateLedger('change-only-thread')
  assert.equal(reloaded?.copies?.length, 2)
})

test('Turn State SQLite ledger cleans up deleted threads, replaces same-tail retries, rejects epoch mismatch on replay, and leaves WebSocket captures read-only', async () => {
  const { deleteTurnStateLedgersForThreads } = await import('../../src/main/api-clients/provider-turn-state.mjs')
  const { loadPersistedTurnStateLedger } = await import('../../src/main/api-clients/provider-turn-state-store.mjs')
  const { prepareOpenAIResponsesWebSocketRequest } = await import('../../src/main/api-clients/experimental/openai-websocket/openai-websocket-request-builder.mjs')
  __resetChainTurnStatesForTests()

  // 1) Retry at the same tail anchor with changed changeKey replaces base.at(-1) instead of stacking duplicate copies.
  const retryCtx = { threadId: 'retry-tail-thread', turnId: 'turn-1', turnStateEpoch: 'ckpt_1' }
  const r1 = send([opener], 'Mode: execute.\nState 1', 'k1', retryCtx)
  assert.equal(r1.filter(row => row.role === 'developer').length, 1)
  const r2 = send([opener], 'Mode: execute.\nState 2', 'k2', retryCtx)
  assert.deepEqual(r2, [opener, state('Mode: execute.\nState 2')], 'same-tail retry replaces instead of stacking duplicates')

  // 2) Unconditional epoch mismatch check on turnStateReplay drops stale-epoch copies even when one side is empty.
  const replayedMismatch = appendTurnStateMessage(
    [opener, { role: 'user', content: 'Summarize' }],
    '',
    'openai',
    null,
    { requestContext: { threadId: 'retry-tail-thread', turnId: 'turn-1', turnStateEpoch: 'ckpt_2', turnStateReplay: true } },
  )
  assert.equal(replayedMismatch.filter(row => row.role === 'developer').length, 0, 'different epoch never replays old copies')
  const replayedEmptyEpoch = appendTurnStateMessage(
    [opener, { role: 'user', content: 'Summarize' }],
    '',
    'openai',
    null,
    { requestContext: { threadId: 'retry-tail-thread', turnId: 'turn-1', turnStateEpoch: '', turnStateReplay: true } },
  )
  assert.equal(replayedEmptyEpoch.filter(row => row.role === 'developer').length, 0, 'empty epoch never matches non-empty ledger epoch')

  // 3) Thread deletion wipes SQLite Turn State ledger completely across restarts.
  assert.ok(loadPersistedTurnStateLedger('retry-tail-thread'))
  deleteTurnStateLedgersForThreads(['retry-tail-thread'])
  __simulateTurnStateProcessRestartForTests()
  assert.equal(loadPersistedTurnStateLedger('retry-tail-thread'), null)

  // 4) prepareOpenAIResponsesWebSocketRequest defaults record=false so preview/capture never mutates persisted ledgers.
  const wsThreadId = 'ws-capture-readonly'
  prepareOpenAIResponsesWebSocketRequest({
    model: 'gpt-5',
    messages: [opener],
    requestContext: { threadId: wsThreadId, turnId: 'turn-1', turnState: 'Mode: execute.', turnStateChangeKey: 'exec' },
  })
  assert.equal(loadPersistedTurnStateLedger(wsThreadId), null, 'capture/preview WebSocket build does not write ledger')
})

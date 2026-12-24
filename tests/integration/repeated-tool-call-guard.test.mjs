import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildExplorationToolCallBatchSignature,
  buildRepeatedToolCallBatchSignature,
  recordRepeatedToolCallBatch,
} from '../../src/main/chat/repeated-tool-call-guard.mjs'

test('repeated tool call batch signature is stable across key order differences', () => {
  const a = buildRepeatedToolCallBatchSignature([{
    name: 'run_command',
    input: {
      cwd: 'C:/repo',
      command: 'npm test',
    },
  }])
  const b = buildRepeatedToolCallBatchSignature([{
    name: 'run_command',
    input: {
      command: 'npm test',
      cwd: 'C:/repo',
    },
  }])

  assert.equal(a, b)
})

test('repeated tool call guard blocks after three identical rounds', () => {
  const state = {}
  const toolCalls = [{
    name: 'read_file',
    input: { path: 'src/app.js' },
  }]

  const first = recordRepeatedToolCallBatch({ state, toolCalls })
  const second = recordRepeatedToolCallBatch({ state, toolCalls })
  const third = recordRepeatedToolCallBatch({ state, toolCalls })

  assert.equal(first.repeatedCount, 1)
  assert.equal(first.blocked, false)
  assert.equal(second.repeatedCount, 2)
  assert.equal(second.blocked, false)
  assert.equal(third.repeatedCount, 3)
  assert.equal(third.blocked, true)
})

test('repeated tool call guard resets when the batch changes', () => {
  const state = {}

  recordRepeatedToolCallBatch({
    state,
    toolCalls: [{ name: 'read_file', input: { path: 'src/a.js' } }],
  })
  recordRepeatedToolCallBatch({
    state,
    toolCalls: [{ name: 'read_file', input: { path: 'src/a.js' } }],
  })

  const changed = recordRepeatedToolCallBatch({
    state,
    toolCalls: [{ name: 'read_file', input: { path: 'src/b.js' } }],
  })

  assert.equal(changed.repeatedCount, 1)
  assert.equal(changed.blocked, false)
})

test('exploration signature treats overlapping file ranges as the same exploration family', () => {
  const a = buildExplorationToolCallBatchSignature([{
    name: 'read_file',
    input: { path: 'src/app.js', start_line: 1, end_line: 500 },
  }])
  const b = buildExplorationToolCallBatchSignature([{
    name: 'read_file',
    input: { path: 'src\\app.js', start_line: 50, end_line: 550 },
  }])

  assert.equal(a, b)
})

test('exploration guard blocks after repeated near-duplicate search rounds', () => {
  const state = {}
  const first = recordRepeatedToolCallBatch({
    state,
    toolCalls: [{
      name: 'search_code',
      input: { query: 'Auth Session', path: 'src' },
    }],
    maxConsecutiveIdenticalRounds: 4,
    signatureBuilder: buildExplorationToolCallBatchSignature,
  })
  const second = recordRepeatedToolCallBatch({
    state,
    toolCalls: [{
      name: 'search_code',
      input: { query: '  auth   session ', path: 'src/' },
    }],
    maxConsecutiveIdenticalRounds: 4,
    signatureBuilder: buildExplorationToolCallBatchSignature,
  })
  const third = recordRepeatedToolCallBatch({
    state,
    toolCalls: [{
      name: 'search_code',
      input: { query: 'auth session', path: 'src' },
    }],
    maxConsecutiveIdenticalRounds: 4,
    signatureBuilder: buildExplorationToolCallBatchSignature,
  })
  const fourth = recordRepeatedToolCallBatch({
    state,
    toolCalls: [{
      name: 'search_code',
      input: { query: 'auth session', path: 'src', limit: 10 },
    }],
    maxConsecutiveIdenticalRounds: 4,
    signatureBuilder: buildExplorationToolCallBatchSignature,
  })

  assert.equal(first.blocked, false)
  assert.equal(second.blocked, false)
  assert.equal(third.blocked, false)
  assert.equal(fourth.repeatedCount, 4)
  assert.equal(fourth.blocked, true)
})

test('paging through one search with offsets is not a near-duplicate loop', () => {
  const state = {}
  const pages = [0, 50, 100, 150, 200].map(offset => recordRepeatedToolCallBatch({
    state,
    toolCalls: [{ name: 'search_code', input: { query: 'auth session', path: 'src', offset, limit: 50 } }],
    maxConsecutiveIdenticalRounds: 4,
    signatureBuilder: buildExplorationToolCallBatchSignature,
  }))
  assert.ok(pages.every(page => !page.blocked))
})

// Gemini CLI's loop check (loopDetectionService.ts): a cycle of 1 to 5 calls repeating at the tail.
test('a cycle of two to five batches repeated three times in a row is blocked; an interleaved one is not', () => {
  const batch = (path) => [{ name: 'read_file', input: { path } }]
  const run = (paths) => { const state = {}; return paths.map((path) => recordRepeatedToolCallBatch({ state, toolCalls: batch(path) })) }
  const ab = run(['a', 'b', 'a', 'b', 'a', 'b'])
  assert.deepEqual(ab.map((row) => row.blocked), [false, false, false, false, false, true])
  assert.equal(ab.at(-1).cycleLength, 2)
  assert.equal(ab.at(-1).repeatedCount, 3)
  const abc = run(['a', 'b', 'c', 'a', 'b', 'c', 'a', 'b', 'c'])
  assert.equal(abc.findIndex((row) => row.blocked), 8)
  assert.equal(abc.at(-1).cycleLength, 3)
  // A different batch inside the cycle breaks it, as in Gemini CLI.
  assert.equal(run(['a', 'b', 'a', 'x', 'b', 'a', 'b', 'a']).some((row) => row.blocked), false)
  // One batch over and over stays the consecutive count, without a cycle length.
  const same = run(['a', 'a', 'a'])
  assert.equal(same.at(-1).blocked, true)
  assert.equal(same.at(-1).cycleLength, undefined)
})

/** Runs rounds of [tool name, input, result] with the history a turn keeps, and returns each round's outcome. */
function playRounds(rounds) {
  const state = {}
  const history = []
  return rounds.map(([name, input, result], index) => {
    const id = `call_${index}`
    const outcome = recordRepeatedToolCallBatch({ state, history, toolCalls: [{ id, name, input }] })
    history.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: name, output: { type: 'text', value: result } }] })
    return outcome
  })
}

test('stepping a page and reading what it shows is progress, however often it is done', () => {
  const step = (hour) => [
    ['browser_action', { action: 'click', selector: '#back' }, 'Clicked button "- 1 hour"'],
    ['browser_action', { action: 'read_text', selector: '#card' }, `${hour}:22 local`],
  ]
  const outcomes = playRounds(Array.from({ length: 14 }, (_, hour) => step(hour)).flat())
  assert.equal(outcomes.some((row) => row.blocked), false)
})

test('the same calls with the same results are still a loop', () => {
  const pair = [['read_file', { path: 'a' }, 'one'], ['read_file', { path: 'b' }, 'two']]
  assert.deepEqual(playRounds([...pair, ...pair, ...pair]).map((row) => row.blocked), [false, false, false, false, false, true])
  const command = (seconds) => ['run_command', { command: 'npm test' }, `1 failed in ${seconds}s`]
  assert.equal(playRounds([command(2), command(3), command(4)]).at(-1).blocked, true, 'timings alone are no progress')
  for (const [text, again] of [['ok in 1.2s', 'ok in 950ms'], ['ran 2026-12-24T10:00:01 pid 412', 'ran 2026-12-24T10:00:09 pid 977'], ['duration_ms 12.5', 'duration_ms 9'], ['in 1m 4s', 'in 58s'].map((line) => line.replace('58s', '2m 8s'))]) {
    const run = (result) => ['run_command', { command: 'npm test' }, result]
    assert.equal(playRounds([run(text), run(again), run(text)]).at(-1).blocked, true, text)
  }
})

test('a poll whose result changed starts the count again', () => {
  const poll = (text) => ['read_terminal', { id: 't1' }, text]
  const outcomes = playRounds([poll('10%'), poll('40%'), poll('80%'), poll('80%'), poll('80%')])
  assert.deepEqual(outcomes.map((row) => row.blocked), [false, false, false, false, true])
})

test('the same button or key may be used ten times in a row before it counts as a loop', () => {
  const press = ['browser_action', { action: 'press', key: 'ArrowRight' }, 'Pressed "ArrowRight"']
  const outcomes = playRounds(Array(11).fill(press))
  assert.equal(outcomes.findIndex((row) => row.blocked), 9)
  assert.equal(outcomes[9].threshold, 10)
  assert.equal(outcomes[10].repeatedCount, 11)
})

test('a command whose counts or percentages change is progress', () => {
  for (const results of [['10%', '40%', '70%'], ['12 failed in 3s', '7 failed in 3s', '2 failed in 3s'], ['3 of 9 files', '5 of 9 files', '9 of 9 files']]) {
    const outcomes = playRounds(results.map((text) => ['run_command', { command: 'npm test' }, text]))
    assert.equal(outcomes.some((row) => row.blocked), false, results[0])
  }
})

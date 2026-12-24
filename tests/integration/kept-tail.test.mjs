import test from 'node:test'
import assert from 'node:assert/strict'
import { KEPT_TAIL_MAX_MESSAGES, keptTailBudget, keptTailStart } from '../../src/main/chat/continuity/kept-tail.mjs'
import { checkpointMessageText, keptMessageText, clipKeptToolOutput, keptEntrySizer, keptMessagesText,
  wholeOutputIndex } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { estimateTextTokens } from '../../src/main/chat/token-utils.mjs'

const entries = sizes => sizes.map(([role, size]) => ({ role, size }))
const start = (rows, options = {}) => keptTailStart(rows, { size: row => row.size, isUser: row => row.role === 'user', ...options })

test('the tail keeps the newest entries within the allowance, from a user message', () => {
  const rows = entries([['user', 1000], ['assistant', 9000], ['user', 100], ['assistant', 8000], ['user', 100], ['assistant', 5000]])
  assert.equal(start(rows), 2, 'the last four entries (13,200) fit 15k; the next 9,000 does not')
  assert.equal(start(rows, { keep: 6000 }), 4, 'the start moves back to the user message before the cut')
})

test('when everything fits, only the latest exchange is kept', () => {
  const rows = entries([['user', 10], ['assistant', 10], ['user', 10], ['assistant', 10]])
  assert.equal(start(rows), 2)
})

test('one exchange that fits whole is summarized and nothing is kept', () => {
  assert.equal(start(entries([['user', 10], ['assistant', 10]])), 2)
  assert.equal(start(entries([['assistant', 10], ['tool', 10], ['assistant', 10]])), 3)
})

test('one long turn with no user message to start at keeps its newest steps within the allowance', () => {
  const rows = entries([['user', 10], ['assistant', 9000], ['tool', 9000], ['assistant', 5000], ['tool', 5000]])
  assert.equal(start(rows), 3, 'the last two entries (10,000) fit 15k; the next 9,000 does not')
  assert.equal(start(entries([['assistant', 9000], ['tool', 9000], ['assistant', 5000]])), 1)
})

test('a long later turn respects the allowance instead of rewinding past it to its user message', () => {
  const rows = entries([['user', 10], ['assistant', 10], ['user', 10], ['assistant', 9000], ['tool', 9000], ['assistant', 5000], ['tool', 5000]])
  assert.equal(start(rows), 5, 'keeps the last 10,000 tokens within 15k instead of rewinding to index 2 (28,010 tokens)')
  const oversized = entries([['user', 10], ['assistant', 10], ['user', 10], ['assistant', 20000], ['assistant', 20000]])
  assert.equal(start(oversized), 5, 'keeps nothing when even the newest entry exceeds the allowance')
})

test('the tail budget is a share of the compaction point: the trigger, or the input limit when lower', () => {
  assert.equal(keptTailBudget(1_000_000, 100_000), 12_000, 'a 100k trigger on a 1M window keeps 12k')
  assert.equal(keptTailBudget(1_000_000, 60_000), 7_200)
  assert.equal(keptTailBudget(50_000, 400_000), 6_000, 'the input limit when it is lower')
  assert.equal(keptTailBudget(1_000_000, 0), 15_000, 'no trigger: the window, capped at 15k')
  assert.equal(keptTailBudget(0, 0), 15_000)
})

// When the steps since the last compaction fit the budget and no user message follows, they are all
// kept. An empty tail makes the model read the same files again right after the compaction.
test('one long turn that fits the budget keeps its newest steps within half of it, and the cut still moves', () => {
  const rows = entries([['user', 10], ['assistant', 3000], ['tool', 3000], ['assistant', 3000], ['tool', 3000]])
  assert.equal(start(rows), 3, 'the last two entries (6,000) fit half of 15k; the third would make 9,000')
  const small = entries([['assistant', 30], ['tool', 30], ['assistant', 30], ['tool', 30]])
  assert.equal(start(small), 2, 'steps that all fit half still keep the newer half, so the working set survives')
})

test('a 100k trigger on a 1M window: every compaction of one long turn moves the cut and keeps a bounded working tail', () => {
  const keep = keptTailBudget(1_000_000, 100_000)
  // Steps since the previous compaction alternate between fewer and more than the budget holds.
  const growth = [6, 20, 5, 14, 8, 30, 4]
  let floor = 0, sequence = 0
  const turn = [{ role: 'user', size: 50, id: sequence++ }]
  for (const steps of growth) {
    for (let i = 0; i < steps; i++) turn.push({ role: i % 2 ? 'tool' : 'assistant', size: 1500, id: sequence++ })
    const since = turn.filter(row => row.id >= floor)
    const index = start(since, { keep })
    const kept = since.slice(index)
    assert.ok(index > 0, `the cut moves forward (${steps} steps)`)
    assert.ok(kept.length > 0, `a working tail is kept (${steps} steps)`)
    assert.ok(kept.reduce((sum, row) => sum + row.size, 0) <= keep, 'the tail stays within the budget')
    // The next compaction chooses its tail from what came after this one started.
    floor = sequence
  }
})

test('when the budget cut lands mid-turn before a newer turn, the tail starts at the newer turn', () => {
  const rows = entries([['user', 100], ['assistant', 10000], ['tool', 2000], ['assistant', 2000], ['user', 100], ['assistant', 5000]])
  assert.equal(start(rows), 4, 'avoids keeping the end of the earlier turn while staying within 15k')
})

test('the checkpoint message carries the summary and the recent messages as text', () => {
  const recent = [
    { role: 'user', content: 'Fix the build' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'hidden' }, { type: 'text', text: 'Reading it.' },
      { type: 'tool-call', toolName: 'read_file', input: { path: 'a.js' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', output: { type: 'text', value: 'x'.repeat(2000) } }] },
  ].map(keptMessageText).join('\n\n')
  assert.ok(!recent.includes('hidden'), 'reasoning is left out')
  assert.match(recent, /^User: Fix the build/)
  assert.match(recent, /Tool call: read_file\(\{"path":"a.js"\}\)/)
  assert.match(recent, /Tool output: x{1250}\n\(rest of the output left out\)$/)
  const text = checkpointMessageText('## Goal\nShip it.', recent)
  assert.match(text, /^<earlier-conversation>\n/)
  assert.match(text, /<conversation-summary>\n## Goal\nShip it.\n<\/conversation-summary>/)
  assert.match(text, /<latest-messages>\nUser: Fix the build/)
  assert.ok(!checkpointMessageText('S', '').includes('<latest-messages>'))
})

test('a kept tool result with any error output type reads as a tool error', () => {
  const result = output => keptMessageText({ role: 'tool', content: [{ type: 'tool-result', toolName: 'run', output }] })
  assert.match(result({ type: 'error-json', value: { code: 1 } }), /^Tool error: \{"code":1\}$/)
  assert.match(result({ type: 'error-text', value: 'boom' }), /^Tool error: boom$/)
  assert.match(result({ type: 'json', value: { ok: true } }), /^Tool output: /)
})

test('the newest kept tool output stays whole when it and what follows fit the tail budget; older ones are clipped', () => {
  const read = (path, value) => [
    { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', input: { path } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', output: { type: 'text', value } }] },
  ]
  const older = 'o'.repeat(4000), newest = `${'n'.repeat(39_000)}\nFull output 77830 chars. Continue with read_tool_result handle "spill_x" at offset 39001.`
  const rows = [{ role: 'user', content: 'Record the logs' }, ...read('a.txt', older), ...read('b.txt', newest),
    { role: 'assistant', content: 'Reading the rest of b.txt.' }]
  assert.equal(wholeOutputIndex(rows, 15_000), 4)
  const text = keptMessagesText(rows, { keep: 15_000 })
  assert.ok(text.includes(newest), 'the newest output is whole, its continue handle included')
  assert.match(text, /Tool output: o{1250}\n\(rest of the output left out\)/, 'the older output keeps its first 1,250 characters')
  // A budget the whole output does not fit clips it like the others; so does no budget.
  for (const keep of [5_000, 0]) {
    assert.equal(wholeOutputIndex(rows, keep), -1)
    assert.ok(!keptMessagesText(rows, { keep }).includes('spill_x'))
  }
  // The tail is chosen on the same sizes, so the whole output counts toward the budget.
  const size = keptEntrySizer(rows, 15_000)
  assert.equal(size(rows[4]), estimateTextTokens(keptMessageText(rows[4], { wholeOutput: true })))
  assert.equal(size(rows[2]), estimateTextTokens(keptMessageText(rows[2])))
  assert.ok(size(rows[4]) > 9_000 && size(rows[2]) < 400)
  assert.equal(keptTailStart(rows, { size, isUser: row => row.role === 'user', keep: 10_000 }), 3,
    'with 10k the tail holds the whole newest read and nothing older')
})

test('a clipped tool output never splits a surrogate pair', () => {
  const value = '😀'.repeat(1300)
  assert.equal(Array.from(clipKeptToolOutput(value).split('\n')[0]).length, 1250)
})

// The bodies of write_file calls are already on disk. Kept whole, they fill the tail and push out
// the reads in progress.
test('kept tool calls keep their short arguments and a head of each long one; the sizer measures that text', async () => {
  const { formatKeptToolCallInput, KEPT_TOOL_INPUT_CHARS } = await import('../../src/main/chat/continuity/checkpoint-message.mjs')
  const code = n => Array.from({ length: 400 }, (_, line) => `export const value${n}_${line} = ${line}`).join('\n').slice(0, 8_000)
  const writes = Array.from({ length: 7 }, (_, n) => ({ role: 'assistant',
    content: [{ type: 'tool-call', toolCallId: `w${n}`, toolName: 'write_file', input: { path: `src/module-${n}.ts`, content: code(n) } }] }))
  const raw = writes.reduce((sum, row) => sum + JSON.stringify(row.content[0].input).length, 0)
  const text = keptMessagesText(writes)
  assert.ok(raw > 56_000 && text.length < 3_000, `${raw} -> ${text.length}`)
  for (let n = 0; n < 7; n++) {
    assert.ok(text.includes(`Tool call: write_file({"path":"src/module-${n}.ts","content":"${code(n).slice(0, 20).replace(/\n/g, '\n')}`))
    assert.ok(!text.includes(code(n).slice(0, 400).replace(/\n/g, '\n')))
  }
  assert.match(text, /… \(7800 more characters left out; \d+ lines in all\)"\}\)/)
  // The tail chooser sizes the same text the checkpoint renders.
  const size = keptEntrySizer(writes, 12_000)
  assert.equal(writes.reduce((sum, row) => sum + size(row), 0), writes.reduce((sum, row) => sum + estimateTextTokens(keptMessageText(row)), 0))
  assert.equal(size(writes[0]), estimateTextTokens(keptMessageText(writes[0])))
  // Short calls are unchanged, byte for byte.
  for (const input of [{ path: 'src/a.ts' }, { command: 'npm test', cwd: 'app', timeout: 60, background: false },
    { path: 'src/a.ts', pattern: 'export', startLine: 3, endLine: 40 }, { edits: [{ oldText: 'a', newText: 'b' }] }]) {
    assert.equal(formatKeptToolCallInput(input), JSON.stringify(input))
  }
  assert.equal(formatKeptToolCallInput(undefined), '{}')
  // Nested long values are shortened too; a whole input that stays long is cut at the limit.
  const edits = formatKeptToolCallInput({ path: 'a.ts', edits: [{ oldText: 'o'.repeat(900), newText: 'n'.repeat(900) }] })
  assert.match(edits, /^\{"path":"a.ts","edits":\[\{"oldText":"o{200}… \(700 more characters left out; 1 line in all\)","newText":"n{200}…/)
  const wide = formatKeptToolCallInput(Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`field${n}`, 'v'.repeat(250)])))
  assert.ok(wide.endsWith('\n(rest of the input left out)') && Array.from(wide.split('\n')[0]).length === KEPT_TOOL_INPUT_CHARS)
  assert.ok(formatKeptToolCallInput('s'.repeat(2_000)).startsWith(`${'s'.repeat(KEPT_TOOL_INPUT_CHARS)}\n(rest`))
})

test('a clipped tool call input never splits a surrogate pair', async () => {
  const { formatKeptToolCallInput } = await import('../../src/main/chat/continuity/checkpoint-message.mjs')
  const field = JSON.parse(formatKeptToolCallInput({ content: '😀'.repeat(400) })).content
  assert.equal(Array.from(field.split('…')[0]).length, 200)
  assert.ok(Array.from(field.split('…')[0]).every(char => char === '😀'))
  assert.match(field, /… \(200 more characters left out; 1 line in all\)$/)
  const whole = formatKeptToolCallInput('😀'.repeat(900)).split('\n')[0]
  assert.equal(Array.from(whole).length, 800)
  assert.ok(Array.from(whole).every(char => char === '😀'))
})

test('the tail gives way to a large fixed part, down to a floor that keeps the latest steps', async () => {
  const { KEPT_TAIL_FLOOR_TOKENS } = await import('../../src/main/chat/continuity/kept-tail.mjs')
  assert.equal(keptTailBudget(1_000_000, 100_000, 20_000), 12_000, 'a 20k fixed part leaves the full 12k share')
  assert.equal(keptTailBudget(1_000_000, 100_000, 38_000), 7_000, '45k of the point less the 38k fixed part')
  assert.equal(keptTailBudget(1_000_000, 100_000, 60_000), KEPT_TAIL_FLOOR_TOKENS, 'never below the floor')
  assert.equal(keptTailBudget(30_000, 0, 60_000), 3_600, 'the share when it is below the floor')
  assert.equal(keptTailBudget(1_000_000, 100_000, 0), keptTailBudget(1_000_000, 100_000))
})

test('keptTailStart enforces maxMessages even when a user boundary falls inside the token window', () => {
  assert.equal(KEPT_TAIL_MAX_MESSAGES, 36)

  // All entries fit the token budget (10.6k <= 12k), with a user opener near index 2 followed by 68
  // small steps.
  const allFit = [
    { role: 'user', size: 80 },
    { role: 'assistant', size: 120 },
    { role: 'user', size: 100 },
    ...Array.from({ length: 68 }, (_, i) => ({ role: i % 2 ? 'tool' : 'assistant', size: 150 })),
  ]
  const startAllFit = start(allFit, { keep: 12_000 })
  assert.equal(allFit.length - startAllFit, KEPT_TAIL_MAX_MESSAGES,
    'clamps to KEPT_TAIL_MAX_MESSAGES instead of keeping 69 entries back to index 2')

  // When a newer user boundary IS within maxMessages, snapping to it still works.
  const recentTurn = [...allFit, { role: 'user', size: 100 }, { role: 'assistant', size: 150 }, { role: 'tool', size: 150 }]
  assert.equal(start(recentTurn, { keep: 12_000 }), allFit.length, 'keeps only the latest short exchange')

  // Path 2 (start > 0): older entries exceed keep, a user opener lies between start and messageFloor.
  const exceeded = [
    { role: 'user', size: 8_000 },
    { role: 'assistant', size: 8_000 },
    { role: 'user', size: 100 },
    ...Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'tool' : 'assistant', size: 150 })),
  ]
  const startExceeded = start(exceeded, { keep: 12_000 })
  assert.equal(exceeded.length - startExceeded, KEPT_TAIL_MAX_MESSAGES,
    'does not bypass messageFloor when an earlier user message lies inside [start, messageFloor)')

  // If another user boundary sits inside [messageFloor, end), snap cleanly to that newer turn.
  const twoTurnsExceeded = [
    ...exceeded,
    { role: 'user', size: 100 },
    ...Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'tool' : 'assistant', size: 150 })),
  ]
  assert.equal(start(twoTurnsExceeded, { keep: 12_000 }), exceeded.length,
    'snaps to the newer user boundary within messageFloor to avoid keeping earlier turn tail')
})

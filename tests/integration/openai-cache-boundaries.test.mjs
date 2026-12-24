import test from 'node:test'
import assert from 'node:assert/strict'
import { placeOpenAIRecordedContext, applyOpenAITurnInstructions } from '../../src/main/api-clients/openai-turn-instructions.mjs'
import { buildOpenAIPromptCacheKey } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'

const note = (turnId, text) => ({ role: 'system', content: `ADDOM prior-turn context (application records, not assistant-authored text):\n${text}`,
  addomHistory: { turnId, contextKind: 'execution_evidence' } })
const recorded = (kind, role, content) => ({ role, content, addomContext: { kind, version: 1 } })
const browser = { role: 'user', content: 'Browser state', addomContext: { kind: 'browser_runtime_state', ephemeral: true } }
const call = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }], addomHistory: { turnId: 'now' } }
const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] }

// The checkpoint layout: instructions, then a note and the archive row hoisted
// before the history they describe.
const checkpointRows = () => [
  { role: 'system', content: 'Base prompt' },
  note('t1', 'T1_NOTE'),
  recorded('archived_sources', 'assistant', 'ARCHIVE'),
  { role: 'user', content: 'Old request', addomHistory: { turnId: 't1' } },
  { role: 'assistant', content: 'Old answer', addomHistory: { turnId: 't1' } },
  { role: 'user', content: 'Current request', addomHistory: { turnId: 'now' } },
  call, result, browser,
]
const label = row => row.addomContext?.kind || row.addomHistory?.contextKind || String(row.content?.[0]?.type || row.content)

test('a note follows its turn; the archive row and browser state keep their places', () => {
  const placed = placeOpenAIRecordedContext(checkpointRows())
  assert.deepEqual(placed.map(label), ['Base prompt', 'archived_sources', 'Old request', 'Old answer', 'execution_evidence', 'Current request',
    'tool-call', 'tool-result', 'browser_runtime_state'])
  assert.deepEqual(placeOpenAIRecordedContext(placed), placed, 'placing again changes nothing')
})

test('a note is not placed between a tool call and its result', () => {
  const rows = [{ role: 'system', content: 'Base prompt' }, note('t1', 'T1_NOTE'), { role: 'user', content: 'Old request', addomHistory: { turnId: 't1' } },
    { ...call, addomHistory: { turnId: 't1' } }, result, { role: 'user', content: 'Current request', addomHistory: { turnId: 'now' } }]
  assert.deepEqual(placeOpenAIRecordedContext(rows).map(label), ['Base prompt', 'Old request', 'tool-call', 'tool-result', 'execution_evidence', 'Current request'])
})

test('without notes the rows are returned unchanged', () => {
  const rows = [{ role: 'system', content: 'Base prompt' }, recorded('archived_sources', 'assistant', 'ARCHIVE'),
    { role: 'user', content: 'Current request', addomHistory: { turnId: 'now' } }]
  assert.equal(placeOpenAIRecordedContext(rows), rows)
})

test('leading host instructions stay as a developer input item and a later developer item keeps its place', () => {
  const body = applyOpenAITurnInstructions({ model: 'gpt-6-luna', input: [
    { role: 'system', content: 'Base prompt' }, { role: 'user', content: [{ type: 'input_text', text: 'Request' }] },
    { role: 'developer', content: 'FACTS' }] })
  assert.equal(body.instructions, undefined)
  assert.deepEqual(body.input.map(item => item.role), ['developer', 'user', 'developer'])
  assert.equal(body.input[0].content, 'Base prompt')
  assert.equal(body.input[2].content, 'FACTS')
})

test('the cache key is built from the leading instructions only', () => {
  const key = rows => buildOpenAIPromptCacheKey({ modelId: 'gpt-5.5', threadId: 'thread', messages: rows, toolNames: ['read_file'] })
  const base = checkpointRows()
  const changed = base.map(row => row.addomHistory?.contextKind ? note('t1', 'NEW NOTE') : row)
  assert.equal(key(changed), key(base), 'notes do not change the key')
  assert.notEqual(key([{ role: 'system', content: 'Other prompt' }, ...base.slice(1)]), key(base))
})

test('a compaction summary call makes no cache writes on GPT-5.6+', async () => {
  const { applyOpenAIPromptCacheWrites } = await import('../../src/main/api-clients/openai-turn-instructions.mjs')
  const body = applyOpenAITurnInstructions({ model: 'gpt-6-luna', input: [{ role: 'developer', content: 'Summarize' },
    { role: 'user', content: [{ type: 'input_text', text: 'Source' }, { type: 'input_text', text: '[ADDOM CURRENT TURN CONTEXT]\nctx' }] }] })
  assert.equal(body.instructions, undefined)
  assert.deepEqual(body.input[0], { role: 'developer', content: 'Summarize' })
  assert.ok(body.input[1].content[0].prompt_cache_breakpoint, 'a chat request keeps its breakpoint')
  const oneShot = applyOpenAIPromptCacheWrites(body, { cacheWrites: false })
  assert.deepEqual(oneShot.prompt_cache_options, { mode: 'explicit' })
  assert.ok(!JSON.stringify(oneShot.input).includes('prompt_cache_breakpoint'))
  assert.equal(applyOpenAIPromptCacheWrites(body, {}), body, 'chat calls are unchanged')
  const older = { model: 'gpt-5.5', input: [] }
  assert.equal(applyOpenAIPromptCacheWrites(older, { cacheWrites: false }), older, 'older models keep implicit caching')
})

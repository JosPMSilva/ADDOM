import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-result-identity-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { readSource } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function recordFileRead(threadId, text, hash = null) {
  const call = { id: 'call_brand_guide', name: 'read_file', input: { path: 'docs/brand-guide.md' } }
  appendEvent(threadId, { kind: 'tool_pending', turnId: 't1', role: 'assistant', content: '',
    meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [call])) } })
  return appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId: 't1', content: text, meta: {
    toolName: call.name, toolInput: call.input, isError: false, decision: 'approved',
    originalToolResult: { ...captureOriginalToolResult(text, call.id, text), ...(hash ? { hash } : {}) },
    contextEvidence: modelToolEvidence(buildToolResultMessage(call.id, call.name, text, false)) } })
}

test('a result_id the source does not hold still reopens the recorded body, plain and by query', async () => {
  const root = path.join(scratch, 'file-read'), threadId = registerProject(root).activeThread.id
  const body = '# Brand guide\n' + 'Spacing notes. '.repeat(400) + '\nLogo: mark only, no lettering.\n'
  const sourceId = `chat_event:${recordFileRead(threadId, body).eventId}`
  // Values a model sent in a live run: an invented id, the pointer kind and the tool kind.
  for (const resultId of [undefined, 'call_brand_guide', 'result_36333', 'project_file', 'file_read']) {
    const plain = JSON.parse(await readSource(root, { source_id: sourceId, result_id: resultId, max_chars: 200 }, { threadId }))
    assert.equal(plain.status, 'ready', resultId)
    assert.equal(plain.text, body.slice(0, 200))
    const found = JSON.parse(await readSource(root, { source_id: sourceId, result_id: resultId, query: 'no lettering' }, { threadId }))
    assert.equal(found.status, 'ready', resultId)
    assert.match(found.text, /mark only, no lettering/)
  }
})

test('a body that fails its checksum is a gap, not a thrown error, on both the plain and the query path', async () => {
  const root = path.join(scratch, 'damaged'), threadId = registerProject(root).activeThread.id
  const event = recordFileRead(threadId, 'Recorded body', '0'.repeat(64))
  for (const input of [{}, { query: 'body' }]) {
    const reopened = JSON.parse(await readSource(root, { source_id: `chat_event:${event.eventId}`, ...input }, { threadId }))
    assert.equal(reopened.status, 'gap')
    assert.equal(reopened.reason, 'source_not_available')
  }
})

test('a source with several results names the result_id values it holds', async () => {
  const root = path.join(scratch, 'several'), threadId = registerProject(root).activeThread.id
  const message = { role: 'tool', content: ['call_a', 'call_b'].map(id => ({ type: 'tool-result', toolCallId: id, toolName: 'read_file',
    output: { type: 'text', value: `body of ${id}` } })) }
  const event = appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId: 't1', content: '',
    meta: { toolName: 'read_file', contextEvidence: { version: 1, message } } })
  const sourceId = `chat_event:${event.eventId}`
  const unknown = JSON.parse(await readSource(root, { source_id: sourceId, result_id: 'call_c' }, { threadId }))
  assert.equal(unknown.status, 'result_id_required')
  assert.match(unknown.message, /call_a, call_b/)
  const picked = JSON.parse(await readSource(root, { source_id: sourceId, result_id: 'call_b' }, { threadId }))
  assert.equal(picked.status, 'ready')
  assert.equal(picked.text, 'body of call_b')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { captureOriginalToolResult } from '../../src/main/chat/tool-result-original.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-projection-recorded-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('an incomplete legacy preview is a visible original-output gap, never rerun or summarized as complete', async () => {
  const threadId = registerProject(path.join(scratch, 'expired')).activeThread.id
  const message = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'gone', toolName: 'read_file', output: { type: 'text', value: 'only a preview' } }] }
  appendEvent(threadId, { kind: 'tool_result', role: 'assistant', turnId: 'old', content: 'Preview',
    meta: { contextEvidence: { version: 1, message }, toolResultBudget: { truncated: true, persistedOutputHandle: 'spill_no_longer_available' } } })
  for (let n = 0; n < 5; n++) appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `later-${n}`, content: 'Later turn' })
  const result = await prepareRecordedContextRequest({ threadId, history: [{ role: 'system', content: 'System' }, { role: 'user', content: 'Continue' }],
    force: true, modelLimit: 8000, providerId: 'anthropic', model: 'synthetic', apiKey: 'synthetic', summarizer: () => { throw new Error('must not run') } })
  assert.equal(result.status, 'blocked')
  assert.ok(result.compaction.gaps.some(gap => gap.code === 'original_tool_output_unavailable'))
  assert.equal(result.outgoingRequest, null)
})

test('legacy spillover can supply the complete historical body, with scope and original hash verified', async () => {
  const { budgetToolResultForModel } = await import('../../src/main/tools/tool-result-budget.mjs')
  const { getContextRecord } = await import('../../src/main/chat/continuity/context-records.mjs')
  const project = path.join(scratch, 'legacy-spill'), threadId = registerProject(project).activeThread.id
  const original = 'Historical result\r\n' + 'body '.repeat(8000) + 'END_OF_ORIGINAL'
  const budget = budgetToolResultForModel({ result: original, toolName: 'read_file', providerId: 'anthropic', model: 'synthetic',
    budgetChars: 1200, threadId, turnId: 'old', projectRoot: project })
  const message = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'legacy', toolName: 'read_file', output: { type: 'text', value: budget.resultText } }] }
  const saved = appendEvent(threadId, { kind: 'tool_result', role: 'assistant', turnId: 'old', content: 'Display summary',
    meta: { contextEvidence: { version: 1, message }, toolResultBudget: budget.truncationMetadata } })
  const record = getContextRecord({ threadId, sourceId: saved.eventId, representation: 'tool_output', resultId: 'legacy' })
  assert.equal(record.text, original)
  assert.equal(record.provenance, 'verified_spillover_original')
  const structured = { summary: 'ok', details: ['not in the display summary', 42] }
  const { originalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
  assert.equal(originalToolResult({ content: 'ok', meta: { originalToolResult: captureOriginalToolResult(structured, 'json') } }, 'json').text, JSON.stringify(structured))
})


import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { envelopeMarkerResponse } from './context-summary-fixture.mjs'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-release-'))
process.env.ADDOM_USER_DATA_PATH = folder
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { windowCompactionPoint } = await import('../../src/common/chat/compaction-thresholds.mjs')
const { createStreamWithTools, __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(folder, { recursive: true, force: true }) })
test.afterEach(__resetCreateStreamWithToolsForTests)
const system = { role: 'system', content: 'Continue the recorded plan. Host facts describe completed actions.' }
const tools = { read_file: { description: 'Read a project file', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } } }
const oracle = async (_p, _k, messages) => ({ ...envelopeMarkerResponse(messages, /(?:OBS_|RESULT_)\d+/g), usage: { inputTokens: 100, outputTokens: 100 } })

for (const U of [8000, 16000, 32000]) for (const kind of ['code', 'CJK']) test(`near-limit ${kind} envelope just under the compaction point, U=${U}`, async () => {
  // 0.84U, or just under the point where a smaller window compacts first.
  const near = Math.min(Math.floor(0.84 * U), windowCompactionPoint(U) - 50)
  const threadId = registerProject(path.join(folder, `${kind}-${U}`)).activeThread.id
  const current = { role: 'user', content: 'Continue exactly.\r\n  Keep the source formatting.', addomHistory: { turnId: 'now' } }
  const unit = kind === 'code' ? 'const value = { quote: "\\\\", items: [1, 2, 3] };\r\n' : '漢字かな中文：正確な履歴。\n'
  let lo = 0, hi = U * 4
  const envelope = n => [system, { role: 'assistant', content: unit.repeat(n), addomHistory: { turnId: 'old', sourceEventId: 1 } }, current]
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (countContextEnvelope(envelope(mid), tools) <= near) lo = mid; else hi = mid - 1 }
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'old', content: unit.repeat(lo) })
  let calls = 0
  const result = await prepareRecordedContextRequest({ threadId, history: envelope(lo), activeTurnId: 'now',
    providerId: 'anthropic', model: 'fixture', modelLimit: U + 2000, activeToolDefinitions: tools,
    contextBudget: { modelWindowTokens: U + 2000, outputReserveTokens: 2000 },
    summarizer: () => { calls++; throw new Error('Below trigger') } })
  assert.equal(result.status, 'ready', result.compaction.reason)
  assert.equal(calls, 0)
  assert.ok(countContextEnvelope(result.outgoingRequest.messages, tools) <= U)
  assert.ok(countContextEnvelope(result.outgoingRequest.messages, tools) >= near - 0.02 * U)
  assert.ok(result.outgoingRequest.messages.some(m => JSON.stringify(m) === JSON.stringify(current)))
  assert.ok(result.outgoingRequest.messages.some(m => m.content === unit.repeat(lo)))
})

test('a mid-turn cut continues with the request, steering and the latest batches as recent text', async () => {
  const project = path.join(folder, 'mid-turn'), threadId = registerProject(project).activeThread.id, turnId = 'active'
  fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'finished.txt'), 'Finished edit; do not redo.\r\n')
  const original = 'Inspect the files, preserve finished changes, then read next.txt.'
  const steering = 'New instruction: leave finished.txt unchanged and report in plain text.\r\n  This is still the same task.'
  const add = (kind, message, meta = {}) => appendEvent(threadId, { kind, turnId, role: message.role,
    content: typeof message.content === 'string' ? message.content : 'Captured tool batch',
    meta: { ...meta, contextEvidence: { version: 1, message } } })
  add('user_message', { role: 'user', content: original })
  const oid = 'abc123'.repeat(6) + 'abcd'
  add('file_change', { role: 'assistant', content: '' }, { filePath: 'finished.txt', changeType: 'modified', newRevId: 'rev-finished', applied: true })
  const batches = []
  for (let n = 0; n < 20; n++) {
    const toolName = n === 1 ? 'git_commit' : 'read_file', callId = `finished-${n}`
    add('tool_pending', { role: 'assistant', content: [{ type: 'tool-call', toolCallId: callId, toolName, input: { path: `file-${n}.txt` } }] })
    const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: callId, toolName,
      output: { type: 'text', value: `RESULT_${n} ` + 'complete observation '.repeat(260) }, decision: 'approved', isError: false }] }
    add('tool_result', result, { toolName, decision: 'approved', isError: false, ...(n === 1 ? { executionFacts: [{ version: 1, type: 'commit',
      payload: { oid, subject: 'Finished change', changedPaths: ['finished.txt'], repositoryRoot: project } }] } : {}) })
    add('assistant_message', { role: 'assistant', content: `OBS_${n} ` + 'attributed findings '.repeat(300) })
    batches.push(callId)
    if (n === 8) add('midturn_user_message', { role: 'user', content: steering })
  }
  add('plan_updated', { role: 'assistant', content: '' }, { planId: 'work', revision: 2, lifecycle: 'in_progress',
    plan: { tasks: [{ id: 'edit', content: 'Change finished.txt', status: 'completed' }, { id: 'read-next', content: 'Read next.txt', status: 'in_progress' }] } })
  const raw = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const prepared = await prepareRecordedContextRequest({ threadId, history: [system, ...raw], activeTurnId: turnId,
    modelLimit: 32000, contextBudget: { modelWindowTokens: 32000, outputReserveTokens: 2000 }, force: true,
    providerId: 'anthropic', model: 'fixture', apiKey: 'offline', activeToolDefinitions: tools,
    summaryModelLimits: { inputTokens: 16000, outputTokens: 2400 }, summarizer: oracle })
  assert.equal(prepared.status, 'ready', prepared.compaction.reason)
  assert.equal(prepared.compaction.compacted, true)
  const dispatched = []
  __setCreateStreamWithToolsForTests(async (_p, _k, rows) => {
    dispatched.push(rows)
    const context = JSON.stringify(rows)
    for (const text of [original, steering]) assert.ok(context.includes(JSON.stringify(text).slice(1, -1)), text)
    // The checkpoint: the newest batch is recent text, its result clipped at 1,250 characters; the
    // tail is a share of the 32k window's compaction point, so the older batches are summarized.
    const keptBatch = n => context.includes(JSON.stringify(`Tool call: read_file({"path":"file-${n}.txt"})\n\nTool output: RESULT_${n} `).slice(1, -1))
    assert.ok(keptBatch(19), 'batch 19')
    for (const n of [16, 17]) assert.ok(!keptBatch(n), `batch ${n} is summarized`)
    return { text: 'Continue the remaining plan.', toolCalls: [{ id: 'new-step', name: 'read_file', input: { path: 'next.txt' } }] }
  })
  const next = await createStreamWithTools('anthropic', 'offline', prepared.outgoingRequest.messages,
    { model: 'fixture', tools, contextBudget: { modelWindowTokens: 32000, outputReserveTokens: 2000 },
      requestContext: { threadId, turnId } })
  assert.equal(dispatched.length, 1)
  assert.deepEqual(next.toolCalls.map(c => c.input.path), ['next.txt'])
  assert.equal(fs.readFileSync(path.join(project, 'finished.txt'), 'utf8'), 'Finished edit; do not redo.\r\n')
})

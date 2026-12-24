import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureSummary } from './context-summary-fixture.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-refinement-commit-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function fixture(name, words = 1050) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  const history = [{ role: 'system', content: 'Mandatory' }]
  for (let n = 0; n < 40; n++) for (const [kind, role, content] of [
    ['user_message', 'user', `Request ${n}`], ['assistant_message', 'assistant', 'memo '.repeat(words)]]) {
    const source = appendEvent(threadId, { kind, role, content, turnId: `t${n}` })
    history.push({ role, content, addomHistory: { turnId: `t${n}`, sourceEventId: source.eventId } })
  }
  history.push({ role: 'user', content: 'Current request', addomHistory: { turnId: 'current' } })
  return { threadId, history }
}
const options = { modelLimit: 100000, activeTurnId: 'current', providerId: 'anthropic', model: 'synthetic', apiKey: 'synthetic',
  configuredTriggerTokens: 85000, summaryModelLimits: { inputTokens: 100000, outputTokens: 6400 }, retryWait: async () => {} }
const oracle = calls => async (_p, _k, messages) => {
  const request = JSON.parse(messages[1].content); calls.push(request.stage)
  return { text: request.stage === 'check' ? '{"complete":true,"missing":[],"overflow":false,"presentation":[]}' : fixtureSummary('No distinct findings recorded.'), stopReason: 'stop' }
}

test('a future summary reserve and soft target cannot trigger a paid job below T', async () => {
  const { threadId, history } = fixture('below-trigger'), calls = []
  assert.ok(countContextEnvelope(history) < 85000)
  assert.ok(countContextEnvelope(history) > 61000, 'Exercise the target-minus-summary-reserve region')
  const result = await compactHistoryForContextWindow(history, { ...options, threadId, summarizer: oracle(calls) })
  assert.equal(result.status, 'retained', result.reason)
  assert.equal(result.compacted, false)
  assert.deepEqual(calls, [])
  assert.equal(loadContextCheckpoint({ threadId }), null)
  for (const row of history.filter(m => m.role === 'user')) assert.ok(result.history.some(m => m.content === row.content))
})

test('heavy historical user text below the trigger starts no compaction and keeps every request', async () => {
  const { threadId, history } = fixture('user-budget', 1), calls = []
  for (let n = 0; n < 60; n++) {
    const content = `Older request ${n} ` + 'recorded '.repeat(350), turnId = `large-${n}`
    const source = appendEvent(threadId, { kind: 'user_message', role: 'user', content, turnId })
    history.splice(-1, 0, { role: 'user', content, addomHistory: { turnId, sourceEventId: source.eventId } })
  }
  const result = await compactHistoryForContextWindow(history, { ...options, threadId, summarizer: oracle(calls) })
  assert.equal(result.status, 'retained', result.reason)
  assert.equal(result.compacted, false)
  assert.ok(result.triggerEstimateTokens < result.compactionPolicy.triggerTokens)
  assert.deepEqual(calls, [])
  assert.equal(loadContextCheckpoint({ threadId }), null)
  for (const row of history.filter(m => m.role === 'user')) assert.ok(result.history.some(m => m.content === row.content))
})

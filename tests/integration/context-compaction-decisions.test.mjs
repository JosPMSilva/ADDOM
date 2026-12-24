// How the output reserve and an earlier trigger change when a compaction starts.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { envelopeMarkerResponse, summaryRequestStage } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-compaction-decisions-'))
const previousUserDataPath = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint, assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { contextInputLimit, countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const results = []

function summarizer({ fail = false, calls = [] } = {}) {
  return async (_provider, _key, messages) => {
    if (fail) throw new Error('Synthetic summary outage')
    calls.push({ stage: summaryRequestStage(messages) })
    return envelopeMarkerResponse(messages, /FACT\[[^\]\r\n]+\]/g)
  }
}

function record(name, actual, pass) {
  results.push({ name, baseline: 'c22a89fa0', actual, pass })
  assert.ok(pass, `${name}: ${JSON.stringify(actual)}`)
}
function thread(name) { return registerProject(path.join(scratch, name)).activeThread.id }
function addTurn(threadId, n, words = 150, assistantSteps = 1, assistantWords = 20) {
  const turnId = `turn-${n}`
  const content = `Historical request ${n}: FACT[request-${n}]\n` + 'ordinary '.repeat(words)
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content })
  for (let k = 0; k < assistantSteps; k++) appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId,
    content: `Observed ${n}/${k}: FACT[observation-${n}-${k}]\n` + 'evidence '.repeat(assistantWords) })
  return content
}
const options = { providerId: 'anthropic', model: 'synthetic-policy-model', apiKey: 'synthetic',
  modelLimit: 128000, summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {} }
const currentHistory = content => [{ role: 'system', content: 'Mandatory runtime instructions.' },
  { role: 'user', content, addomHistory: { turnId: 'current' } }]

test.after(() => {
  if (process.env.ADDOM_COMPACTION_REGRESSION_JSON) fs.writeFileSync(process.env.ADDOM_COMPACTION_REGRESSION_JSON,
    JSON.stringify({ referenceBaseline: 'c22a89fa0', results, pass: results.every(row => row.pass) }, null, 2))
  closeDb()
  fs.rmSync(scratch, { recursive: true, force: true })
  if (previousUserDataPath == null) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousUserDataPath
})

test('U applies output reservation once and counts the full tool/message envelope', () => {
  const budget = { modelWindowTokens: 16000, outputReserveTokens: 2000, inputCeilingTokens: 12000 }
  assert.equal(contextInputLimit(budget), 12000)
  assert.equal(contextInputLimit({ ...budget, inputCeilingTokens: 15000 }), 14000)
  assert.equal(contextInputLimit({ ...budget, outputReserveTokens: 16001 }), 0)
  const messages = currentHistory('Continue')
  assert.ok(countContextEnvelope(messages, { example: { description: 'schema '.repeat(500) } }) > countContextEnvelope(messages))
  record('budget-unit-control', { U: contextInputLimit(budget), window: 16000, reserve: 2000, ceiling: 12000 }, true)
})

test('a valid restored checkpoint still honors an earlier automatic provider/price trigger', async () => {
  const id = thread('automatic-trigger')
  for (let n = 0; n < 8; n++) addTurn(id, n, 30, 1, 2200)
  const calls = [], history = currentHistory('Continue without losing the task.')
  const initial = await compactHistoryForContextWindow(history, { ...options, threadId: id, activeTurnId: 'current', force: true,
    summarizer: summarizer({ calls }) })
  assert.equal(initial.status, 'applied', 'Initial checkpoint must exist')
  for (let n = 8; n < 14; n++) addTurn(id, n, 30, 1, 2200)
  const before = assembleFromCheckpoint({ threadId: id, assembly: { systemMessages: [history[0]], currentMessages: [history[1]],
    budget: { modelWindowTokens: 128000 } } })
  assert.equal(before.status, 'ready', 'Hard fit is intentionally not the trigger')
  const previous = loadContextCheckpoint({ threadId: id }), count = calls.length
  const result = await compactHistoryForContextWindow(before.messages, { ...options, threadId: id, activeTurnId: 'current',
    compactionTriggerTokens: 1000, force: false, summarizer: summarizer({ calls }) })
  const next = loadContextCheckpoint({ threadId: id })
  record('restored-trigger', { status: result.status, compacted: result.compacted, inputBefore: before.inputTokens,
    triggerTokens: 1000, newCalls: calls.length - count, watermarkAdvanced: next.throughEventId > previous.throughEventId },
  result.compacted === true && next.throughEventId > previous.throughEventId && calls.length > count)
})


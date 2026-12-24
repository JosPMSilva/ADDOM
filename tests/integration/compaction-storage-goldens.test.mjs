// Provider-request goldens for compaction storage (Gate 2, 0a/0b).
// Each scenario records a checkpoint chain through the real writer, restores it
// on the dispatch path for every route family, and serializes the restored
// envelope through each route's own request builder. The bodies must stay
// byte-identical while the checkpoint storage changes underneath them.
// Regenerate only on purpose: ADDOM_UPDATE_GOLDENS=1 node --test <this file>
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import { fixtureResponse, fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'

// Ids and clock: a uuid sequence per scenario and a frozen clock, so every run
// writes the same rows. Checkpoint ids are then mapped to their commit order, so
// a writer that draws more ids still compares; nothing else is masked.
const nodeCrypto = createRequire(import.meta.url)('node:crypto')
let uuidCounter = 0
nodeCrypto.randomUUID = () => `${(++uuidCounter).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
syncBuiltinESMExports()
const FROZEN_NOW = 1_800_000_000_000
Date.now = () => FROZEN_NOW

const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'compaction-storage-goldens', 'provider-requests.json')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-storage-goldens-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')
const { createSharedStreamWithTools } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { default: deepseek } = await import('../../src/main/api-clients/ai-provider-deepseek.mjs')
const { default: ollama } = await import('../../src/main/api-clients/ai-provider-ollama.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const SYSTEM = { role: 'system', content: 'You are ADDOM. Storage golden fixture.' }
const BUDGET = { modelWindowTokens: 200000, outputReserveTokens: 8000 }
const ROUTES = {
  openai_responses: { providerId: 'openai', model: 'gpt-6-luna' },
  anthropic: { providerId: 'anthropic', model: 'claude-sonnet-4-6' },
  deepseek_chat_completions: { providerId: 'deepseek', model: 'deepseek-flash' },
  ollama: { providerId: 'ollama', model: 'golden-fixture:latest' },
}

// --- fixture writers ------------------------------------------------------
function scenario(name, index) {
  uuidCounter = index * 1_000_000
  const root = path.join(scratch, 'projects', name)
  fs.mkdirSync(root, { recursive: true })
  const registration = registerProject(root)
  return { name, root, threadId: registration.activeThread.id, projectId: registration.project.id, history: [] }
}
function user(s, turnId, content, parts = null) {
  const event = appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId, content, ...(parts ? { meta: { userContentParts: parts } } : {}) })
  s.history.push({ role: 'user', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function assistant(s, turnId, content) {
  const event = appendEvent(s.threadId, { kind: 'assistant_message', role: 'assistant', turnId, content })
  s.history.push({ role: 'assistant', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function toolResult(s, turnId, n, result, archive = null, input = {}) {
  const call = { id: `call_${s.name}_${n}`, name: 'read_file', input }
  const pending = buildAssistantToolUseMessage('', [call])
  appendEvent(s.threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: '', meta: { contextEvidence: modelToolEvidence(pending) } })
  const executionFacts = archive ? [{ version: 1, type: 'source_archive', payload: archive }] : []
  const message = buildToolResultMessage(call.id, call.name, result, false, { archivedSources: archive ? [archive] : [] })
  const event = appendEvent(s.threadId, { kind: 'tool_result', role: 'tool', turnId, content: result, meta: {
    toolName: call.name, toolInput: input, isError: false, decision: 'approved', executionFacts,
    originalToolResult: captureOriginalToolResult(result, call.id, result), contextEvidence: modelToolEvidence(message) } })
  message.addomHistory = { sourceEventId: event.eventId, turnId }
  pending.addomHistory = { turnId }
  s.history.push(pending, message)
}
function plainTurn(s, n, size = 40) {
  user(s, `t${n}`, `Request ${n} from ${s.name}\n  keep exact spacing`)
  assistant(s, `t${n}`, `Answer ${n}. ` + 'Recorded finding. '.repeat(size))
}
function commit(plan, text = `Summary of ${plan.threadId.slice(0, 8)} through ${plan.throughEventId}.`, route = undefined) {
  assert.ok(plan.coverage, JSON.stringify(plan))
  const summaryText = fixtureSummary(text)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop', turnId: 'compaction',
    ...(route ? { route } : {}),
    assembly: { systemMessages: [SYSTEM], currentMessages: [], budget: BUDGET } })
  assert.equal(result.status, 'committed', JSON.stringify({ status: result.status, reason: result.reason }))
  return result
}
const pointer = (kind, extra) => ({ kind, ...extra })

// --- scenarios ------------------------------------------------------------
async function chainWithArchives(index) {
  const s = scenario('chain', index)
  const staged = await stageAttachmentFromBytes({ projectId: s.projectId, threadId: s.threadId, turnId: 't0', mediaType: 'application/pdf',
    fileName: 'a.pdf', bytes: Buffer.from('%PDF golden attachment') })
  const attachmentId = staged.descriptor.attachmentId
  const file = name => [{ type: 'file', attachmentId, filename: name }]
  // One source id read three times with values A, B, A across the boundary.
  const notes = (hash, size) => pointer('project_file', { sourceId: 'project_file:notes.txt', path: 'notes.txt', contentHash: hash.repeat(64), sizeBytes: size })
  user(s, 't0', 'Inspect the attached document', file('a.pdf'))
  assistant(s, 't0', 'The document lists three items. ' + 'Detail. '.repeat(30))
  toolResult(s, 't1', 1, 'notes body v1\n', notes('a', 14), { path: 'notes.txt' }) // A
  assistant(s, 't1', 'Read notes.txt. ' + 'Observation. '.repeat(30))
  // The source store names an attachment from its own row: a repeat reference is the same value.
  user(s, 't2', 'Same document, other name', file('b.pdf'))
  assistant(s, 't2', 'Renamed copy noted. ' + 'Detail. '.repeat(30))
  user(s, 't3', 'Back to the first name', file('a.pdf'))
  assistant(s, 't3', 'First name again. ' + 'Detail. '.repeat(30))
  toolResult(s, 't4', 4, 'page text\n', pointer('web_page', { url: 'https://example.test/page', sizeBytes: 10 }))
  assistant(s, 't4', 'Fetched the page. ' + 'Observation. '.repeat(30))
  user(s, 't5', 'This attachment is gone', [{ type: 'file', attachmentId: 'att_missing_golden', filename: 'gone.pdf' }]) // gap: unavailable
  assistant(s, 't5', 'The attachment bytes are unavailable. ' + 'Detail. '.repeat(30))
  plainTurn(s, 6)
  commit(prepareContextCheckpoint({ threadId: s.threadId }))
  toolResult(s, 't7', 7, 'notes body v2\n', notes('b', 15), { path: 'notes.txt' }) // B
  assistant(s, 't7', 'notes.txt changed. ' + 'Observation. '.repeat(30))
  plainTurn(s, 8)
  plainTurn(s, 9)
  commit(prepareContextCheckpoint({ threadId: s.threadId }))
  user(s, 't10', 'Late reference after the commit', file('b.pdf')) // late source, repeated attachment id
  toolResult(s, 't10', 10, 'notes body v1\n', notes('a', 14), { path: 'notes.txt' }) // A again, after the commit
  toolResult(s, 't10', 11, 'fresh file\n', pointer('project_file', { path: 'fresh.txt', contentHash: 'f'.repeat(64), sizeBytes: 11 }), { path: 'fresh.txt' })
  assistant(s, 't10', 'Late answer. ' + 'Detail. '.repeat(20))
  const head = loadContextCheckpoint({ threadId: s.threadId })
  assert.ok(head.gapTotals.codes.source_archive_bytes_unavailable > 0, 'a missing attachment is a disclosed gap')
  return s
}
async function replacement(index) {
  const s = scenario('replacement', index)
  for (let n = 0; n < 4; n++) plainTurn(s, n)
  toolResult(s, 't4', 4, 'config v1\n', pointer('project_file', { path: 'config.json', contentHash: 'c'.repeat(64), sizeBytes: 10 }), { path: 'config.json' })
  assistant(s, 't4', 'Config read. ' + 'Observation. '.repeat(30))
  plainTurn(s, 5)
  const first = commit(prepareContextCheckpoint({ threadId: s.threadId }))
  plainTurn(s, 6)
  plainTurn(s, 7)
  commit(prepareContextCheckpoint({ threadId: s.threadId, rebuildSources: true, rebuildCheckpointId: first.checkpoint.id }),
    'Rebuilt summary from sources.')
  assert.ok(loadContextCheckpoint({ threadId: s.threadId }).replacesCheckpointId, 'the rebuild replaces the head')
  return s
}
// A 1M-route checkpoint, then a request on a 32k route: the job compacts on the
// 32k route, with the earlier summary in what it summarizes (the real path).
async function smallerWindow(index) {
  const s = scenario('smaller-window', index)
  const largeRoute = { providerId: 'anthropic', model: 'large-fixture', authMethod: 'api_key', apiKey: 'synthetic',
    modelLimits: { inputTokens: 1000000, outputTokens: 64000 } }
  for (let n = 0; n < 3; n++) plainTurn(s, n)
  toolResult(s, 't3', 3, 'data v1\n', pointer('project_file', { path: 'data.csv', contentHash: 'd'.repeat(64), sizeBytes: 8 }), { path: 'data.csv' })
  assistant(s, 't3', 'Data read. ' + 'Observation. '.repeat(30))
  const plan = prepareContextCheckpoint({ threadId: s.threadId, cutEventId: Infinity })
  commit(plan, 'ORIGINAL_ANCHOR\n' +'Old attributed state and its source. '.repeat(2450), largeRoute)
  const summaryRequests = []
  const summarizer = async (providerId, _key, messages, settings) => {
    summaryRequests.push({ providerId, model: settings.model, maxOutputTokens: settings.maxOutputTokens ?? null, messages })
    return fixtureResponse(messages, fixtureSummary('Recorded state retained in a destination-sized summary.'))
  }
  user(s, 'current', 'Continue\r\n  exactly.')
  const result = await prepareRecordedContextRequest({ threadId: s.threadId, summarizer, activeTurnId: 'current',
    history: [SYSTEM, { role: 'user', content: 'Continue\r\n  exactly.', addomHistory: { turnId: 'current' } }],
    providerId: 'ollama', model: 'small-fixture', modelLimit: 30000, authMethod: 'api_key', apiKey: '',
    contextBudget: { modelWindowTokens: 32000, outputReserveTokens: 2000 },
    summaryModelLimits: { inputTokens: 32000, outputTokens: 1800 }, retryWait: async () => {} })
  assert.equal(result.status, 'ready', JSON.stringify(result.compaction?.reason))
  s.history = s.history.filter(row => row.addomHistory?.turnId !== 'current')
  s.budget = { modelWindowTokens: 32000, outputReserveTokens: 2000 } // a checkpoint restores on the window it was cut for
  s.recorded = { summaryRequests, outgoing: [result.outgoingRequest] }
  assert.ok(summaryRequests.length && summaryRequests.every(r => r.providerId === 'ollama'), 'the smaller route writes the summary')
  return s
}
async function emptyArchives(index) {
  const s = scenario('empty', index)
  for (let n = 0; n < 5; n++) plainTurn(s, n)
  commit(prepareContextCheckpoint({ threadId: s.threadId }))
  return s
}
// The real compaction path: the summary requests are provider requests too.
async function recordedRequests(index) {
  const s = scenario('recorded', index)
  const summaryRequests = []
  const summarizer = async (providerId, _key, messages, settings) => {
    summaryRequests.push({ providerId, model: settings.model, maxOutputTokens: settings.maxOutputTokens ?? null, messages })
    return fixtureResponse(messages, fixtureSummary(`Recorded summary ${summaryRequests.length}.`))
  }
  const run = async turnId => {
    const result = await prepareRecordedContextRequest({ threadId: s.threadId, summarizer, force: true, activeTurnId: turnId,
      history: [SYSTEM, ...s.history],
      providerId: 'synthetic', model: 'fixture', apiKey: 'synthetic', authMethod: 'api_key', modelLimit: 60000,
      summaryModelLimits: { inputTokens: 60000, outputTokens: 4000 }, retryWait: async () => {} })
    assert.equal(result.status, 'ready', JSON.stringify(result.compaction?.reason))
    assert.equal(result.compaction.compacted, true, JSON.stringify({ status: result.compaction.status, reason: result.compaction.reason }))
    return result.outgoingRequest
  }
  for (let n = 0; n < 12; n++) plainTurn(s, n, 200)
  toolResult(s, 't12', 12, 'report body\n', pointer('project_file', { path: 'report.md', contentHash: 'e'.repeat(64), sizeBytes: 12 }), { path: 'report.md' })
  assistant(s, 't12', 'Report read. ' + 'Observation. '.repeat(200))
  user(s, 'c1', 'Continue c1')
  const first = await run('c1')
  for (let n = 13; n < 30; n++) plainTurn(s, n, 200)
  user(s, 'c2', 'Continue c2')
  const second = await run('c2')
  s.recorded = { summaryRequests, outgoing: [first, second] }
  s.budget = { modelWindowTokens: 60000 }
  assert.ok(loadContextCheckpoint({ threadId: s.threadId }).parentId, 'the second recorded compaction extends the first')
  return s
}
const SCENARIOS = { chainWithArchives, replacement, smallerWindow, emptyArchives, recordedRequests }

// --- route serialization --------------------------------------------------
async function viaFetch(adapter, providerId, model, messages) {
  const originalFetch = globalThis.fetch, bodies = []
  globalThis.fetch = async (url, init = {}) => {
    if (typeof init.body === 'string' && String(url?.url || url).includes('/chat/completions')) bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ error: { message: 'golden capture stop', code: 400 } }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    await createSharedStreamWithTools({ adapter, providerId, apiKey: 'synthetic', messages,
      options: { model, requestContext: {}, onProviderWarning: () => {} } }).catch(() => {})
  } finally { globalThis.fetch = originalFetch }
  return bodies[0] || null
}
async function wire(routeName, messages) {
  const route = ROUTES[routeName]
  if (routeName === 'deepseek_chat_completions') return viaFetch(deepseek, 'deepseek', route.model, messages)
  if (routeName === 'ollama') return viaFetch(ollama, 'ollama', route.model, messages)
  const captured = await captureProviderRequest({ providerId: route.providerId, model: route.model, apiKey: 'synthetic', messages })
  return captured?.body || null
}

// --- normalization --------------------------------------------------------
function labels() {
  const db = getDb(), map = new Map()
  const threads = db.prepare('SELECT id FROM chat_threads ORDER BY rowid').all()
  threads.forEach((row, n) => map.set(row.id, `<thread:${n + 1}>`))
  for (const row of threads) {
    db.prepare('SELECT id FROM continuity_checkpoints WHERE thread_id=? ORDER BY created_at, rowid').all(row.id)
      .forEach((cp, n) => map.set(cp.id, `<checkpoint:${map.get(row.id)}:${n + 1}>`))
  }
  return map
}
function normalize(value, map) {
  let text = JSON.stringify(value)
  text = text.split(JSON.stringify(scratch).slice(1, -1)).join('<scratch>').split(scratch).join('<scratch>')
  for (const [id, label] of map) text = text.split(id).join(label)
  return JSON.parse(text)
}

async function captureAll() {
  const out = {}
  let index = 1
  for (const [name, build] of Object.entries(SCENARIOS)) {
    const s = await build(index++)
    const entry = out[name] = { routes: {} }
    const activeTurnId = 'current'
    const history = [SYSTEM, ...s.history, { role: 'user', content: `Current request for ${name}`, addomHistory: { turnId: activeTurnId } }]
    for (const routeName of Object.keys(ROUTES)) {
      const route = ROUTES[routeName]
      const restored = checkpointRestore(history, { threadId: s.threadId, activeTurnId, providerId: route.providerId, model: route.model, contextBudget: s.budget || BUDGET })
      assert.equal(restored.selectionStatus, 'restored', `${name}/${routeName}: ${restored.status} ${restored.reason}`)
      // Routes that place context the same way share one envelope; the wire body is per route.
      const same = Object.entries(entry.routes).find(([, other]) => JSON.stringify(other.envelope) === JSON.stringify(restored.messages))
      entry.routes[routeName] = { status: restored.status, selectionStatus: restored.selectionStatus,
        envelope: same ? `same as ${same[0]}` : restored.messages, wire: await wire(routeName, restored.messages) }
      assert.ok(entry.routes[routeName].wire, `${name}/${routeName}: no request captured`)
    }
    if (s.recorded) entry.recorded = s.recorded
  }
  return out
}

test('restored envelopes and provider request bodies match the recorded goldens', async () => {
  const captured = await captureAll()
  const actual = JSON.stringify(normalize(captured, labels()), null, 1) + '\n'
  if (process.env.ADDOM_UPDATE_GOLDENS === '1') {
    fs.mkdirSync(path.dirname(goldenFile), { recursive: true })
    fs.writeFileSync(goldenFile, actual)
    return
  }
  assert.ok(fs.existsSync(goldenFile), 'goldens missing: run with ADDOM_UPDATE_GOLDENS=1 on the baseline code')
  const expected = fs.readFileSync(goldenFile, 'utf8')
  if (actual !== expected) {
    let i = 0
    while (i < actual.length && actual[i] === expected[i]) i++
    assert.fail(`provider requests changed at byte ${i}:\nexpected …${expected.slice(Math.max(0, i - 200), i + 200)}\nactual   …${actual.slice(Math.max(0, i - 200), i + 200)}`)
  }
})

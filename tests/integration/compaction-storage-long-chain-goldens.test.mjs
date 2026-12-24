// Long-chain provider-request goldens for compaction storage.
// One thread runs 32 checkpoint commits through the real writer. The chain mixes:
//   - one source id read with values A, B, A, C;
//   - a shared source referenced unchanged across many checkpoints;
//   - new sources per checkpoint, and late sources after commits;
//   - a missing attachment (non-default "unavailable" disposition);
//   - checkpoints whose coverage has no archive pointers;
//   - a replacement checkpoint and a move to a smaller window;
//   - commit routes that cycle through the five route families.
// At checkpoints 1, 10, 20 and 30, and after each boundary event, the chain is
// restored on the dispatch path for every route family, before and after a
// database close and reopen, and serialized through each route's own request
// builder.
//
// What is stored per route:
//   - deepseek and ollama: the exact body string handed to fetch;
//   - openai responses and anthropic: JSON.stringify of the body the capture
//     helper parsed from the fetch body (the SDK writes the body with
//     JSON.stringify, so this round-trips to the same bytes; checked below on
//     the routes where the raw string is available);
// Normalization, and nothing else: uuids come from a fixed sequence, the clock is
// frozen, thread and checkpoint ids become ordinal labels, and the scratch path
// becomes <scratch>.
// Regenerate only on purpose: ADDOM_UPDATE_GOLDENS=1 node --test <this file>
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import { fixtureResponse, fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'

const nodeCrypto = createRequire(import.meta.url)('node:crypto')
let uuidCounter = 50_000_000
nodeCrypto.randomUUID = () => `${(++uuidCounter).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
syncBuiltinESMExports()
const FROZEN_NOW = 1_800_000_000_000
Date.now = () => FROZEN_NOW

const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'compaction-storage-goldens', 'long-chain-requests.json')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-long-chain-goldens-'))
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

const SYSTEM = { role: 'system', content: 'You are ADDOM. Long-chain storage golden fixture.' }
const BUDGET = { modelWindowTokens: 200000, outputReserveTokens: 8000 }
const ROUTES = {
  openai_responses: { providerId: 'openai', model: 'gpt-6-luna' },
  anthropic: { providerId: 'anthropic', model: 'claude-sonnet-4-6' },
  deepseek_chat_completions: { providerId: 'deepseek', model: 'deepseek-flash' },
  ollama: { providerId: 'ollama', model: 'golden-fixture:latest' },
}
const ROUTE_NAMES = Object.keys(ROUTES)
const LARGE_ROUTE = { providerId: 'anthropic', model: 'large-fixture', authMethod: 'api_key', apiKey: 'synthetic',
  modelLimits: { inputTokens: 1000000, outputTokens: 64000 } }

// --- writers ----------------------------------------------------------------
const s = { threadId: '', projectId: '', history: [], budget: BUDGET, tool: 0 }
function user(turnId, content, parts = null) {
  const event = appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId, content, ...(parts ? { meta: { userContentParts: parts } } : {}) })
  s.history.push({ role: 'user', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function assistant(turnId, content) {
  const event = appendEvent(s.threadId, { kind: 'assistant_message', role: 'assistant', turnId, content })
  s.history.push({ role: 'assistant', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function toolResult(turnId, result, archive = null, input = {}) {
  const call = { id: `call_long_${++s.tool}`, name: 'read_file', input }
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
const projectFile = (file, hash, size) => ({ kind: 'project_file', sourceId: `project_file:${file}`, path: file, contentHash: hash.repeat(64), sizeBytes: size })
const NOTES = ['a', 'b', 'a', 'c'] // one id, values A, B, A, C in turn
function readNotes(turnId, n) {
  const value = NOTES[n % NOTES.length]
  toolResult(turnId, `notes body ${value}\n`, projectFile('notes.txt', value, 12 + NOTES.indexOf(value)), { path: 'notes.txt' })
}
function plainTurn(n, size = 24) {
  user(`t${n}`, `Request ${n}\n  keep exact spacing`)
  assistant(`t${n}`, `Answer ${n}. ` + 'Recorded finding. '.repeat(size))
}
function commit(plan, text, route) {
  assert.ok(plan.coverage, JSON.stringify({ status: plan.status, reason: plan.reason }))
  const summaryText = fixtureSummary(text)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop', turnId: 'compaction',
    route,
    assembly: { systemMessages: [SYSTEM], currentMessages: [], budget: BUDGET } })
  assert.equal(result.status, 'committed', JSON.stringify({ status: result.status, reason: result.reason }))
  return result
}
// The turns that one checkpoint covers. Each kind of source appears on its own
// cadence, so checkpoints differ in what their coverage carries.
async function checkpointTurns(n, attachmentId) {
  const turn = `c${n}`
  if (n % 3 !== 2) {
    user(turn, `Checkpoint ${n} request`)
    if (n % 2 === 1) readNotes(turn, (n - 1) / 2)
    if (n % 3 === 0) toolResult(turn, 'shared body\n', projectFile('shared.txt', 's', 12), { path: 'shared.txt' })
    if (n % 4 === 0) toolResult(turn, `file ${n}\n`, projectFile(`file-${n}.txt`, n.toString(16).slice(-1), 7 + String(n).length), { path: `file-${n}.txt` })
    if (n % 5 === 0) toolResult(turn, `page ${n}\n`, { kind: 'web_page', url: `https://example.test/page-${n}`, sizeBytes: 7 + String(n).length })
    if (n % 7 === 0) user(turn, 'Same attachment again', [{ type: 'file', attachmentId, filename: n % 14 ? 'a.pdf' : 'b.pdf' }])
    if (n === 22 || n === 25) user(turn, 'This attachment is gone', [{ type: 'file', attachmentId: `att_missing_long_${n}`, filename: `gone-${n}.pdf` }])
    assistant(turn, `Checkpoint ${n} findings. ` + 'Observation. '.repeat(20))
  } else {
    plainTurn(n) // no archive pointers in this checkpoint's coverage
  }
  plainTurn(`${n}-tail`, 8) // preserved as the tail at commit
}
function lateSources(n) {
  const turn = `late${n}`
  user(turn, `Late reference after checkpoint ${n}`)
  readNotes(turn, n + 1)
  toolResult(turn, `late file ${n}\n`, projectFile(`late-${n}.txt`, 'e', 10 + String(n).length), { path: `late-${n}.txt` })
  assistant(turn, `Late answer ${n}. ` + 'Detail. '.repeat(10))
}

// --- route serialization ----------------------------------------------------
async function viaFetch(adapter, providerId, model, messages) {
  const originalFetch = globalThis.fetch, bodies = []
  globalThis.fetch = async (url, init = {}) => {
    if (typeof init.body === 'string' && String(url?.url || url).includes('/chat/completions')) bodies.push(init.body)
    return new Response(JSON.stringify({ error: { message: 'golden capture stop', code: 400 } }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    await createSharedStreamWithTools({ adapter, providerId, apiKey: 'synthetic', messages,
      options: { model, requestContext: {}, onProviderWarning: () => {} } }).catch(() => {})
  } finally { globalThis.fetch = originalFetch }
  const raw = bodies[0] || null
  if (raw) assert.equal(JSON.stringify(JSON.parse(raw)), raw, `${providerId}: the transport body is plain JSON.stringify output`)
  return raw
}
async function wire(routeName, messages) {
  const route = ROUTES[routeName]
  if (routeName === 'deepseek_chat_completions') return viaFetch(deepseek, 'deepseek', route.model, messages)
  if (routeName === 'ollama') return viaFetch(ollama, 'ollama', route.model, messages)
  const captured = await captureProviderRequest({ providerId: route.providerId, model: route.model, apiKey: 'synthetic', messages })
  return captured?.body ? JSON.stringify(captured.body) : null
}

// --- capture ----------------------------------------------------------------
async function restoreAll(label) {
  const activeTurnId = 'current'
  const history = [SYSTEM, ...s.history, { role: 'user', content: `Current request at ${label}`, addomHistory: { turnId: activeTurnId } }]
  const routes = {}
  for (const routeName of ROUTE_NAMES) {
    const route = ROUTES[routeName]
    const restored = checkpointRestore(history, { threadId: s.threadId, activeTurnId, providerId: route.providerId, model: route.model, contextBudget: s.budget })
    assert.ok(['restored', 'rebased'].includes(restored.selectionStatus), `${label}/${routeName}: ${restored.status} ${restored.reason}`)
    const same = Object.entries(routes).find(([, other]) => JSON.stringify(other.envelope) === JSON.stringify(restored.messages))
    routes[routeName] = { status: restored.status, selectionStatus: restored.selectionStatus,
      envelope: same ? `same as ${same[0]}` : restored.messages, wire: await wire(routeName, restored.messages) }
    assert.ok(routes[routeName].wire, `${label}/${routeName}: no request captured`)
  }
  return routes
}
// The chain is restored, the database closed and reopened, and restored again:
// the second capture must equal the first.
async function capture(points, label, extra = {}) {
  const before = await restoreAll(label)
  closeDb()
  const after = await restoreAll(label)
  assert.equal(JSON.stringify(after), JSON.stringify(before), `${label}: restart changed the provider requests`)
  const head = loadContextCheckpoint({ threadId: s.threadId })
  points.push({ label, checkpoint: head.id, ...extra, routes: before })
}

async function runChain() {
  const root = path.join(scratch, 'projects', 'long-chain')
  fs.mkdirSync(root, { recursive: true })
  const registration = registerProject(root)
  Object.assign(s, { threadId: registration.activeThread.id, projectId: registration.project.id })
  const staged = await stageAttachmentFromBytes({ projectId: s.projectId, threadId: s.threadId, turnId: 't0', mediaType: 'application/pdf',
    fileName: 'a.pdf', bytes: Buffer.from('%PDF long-chain attachment') })
  const attachmentId = staged.descriptor.attachmentId
  const points = [], recorded = {}
  for (let n = 1; n <= 32; n++) {
    await checkpointTurns(n, attachmentId)
    const route = ROUTES[ROUTE_NAMES[n % ROUTE_NAMES.length]]
    if (n === 15) {
      // Replacement: rebuild the head from all recorded sources.
      const head = loadContextCheckpoint({ threadId: s.threadId })
      commit(prepareContextCheckpoint({ threadId: s.threadId, rebuildSources: true, rebuildCheckpointId: head.id }),
        `Rebuilt summary at checkpoint ${n}.`, route)
      assert.equal(loadContextCheckpoint({ threadId: s.threadId }).replacesCheckpointId, head.id)
      await capture(points, 'after_replacement_c15')
      continue
    }
    if (n === 22) {
      // A large summary on a 1M route, then a request on a 32k route: the job
      // compacts on the 32k route, with the earlier summary in its input.
      commit(prepareContextCheckpoint({ threadId: s.threadId, cutEventId: Infinity }),
        'ORIGINAL_ANCHOR\n' + 'Old attributed state and its source. '.repeat(2450), LARGE_ROUTE)
      const summaryRequests = []
      const summarizer = async (providerId, _key, messages, settings) => {
        summaryRequests.push({ providerId, model: settings.model, maxOutputTokens: settings.maxOutputTokens ?? null, messages })
        return fixtureResponse(messages, fixtureSummary('Recorded state retained in a destination-sized summary.'))
      }
      user('downshift', 'Continue\r\n  exactly.')
      const result = await prepareRecordedContextRequest({ threadId: s.threadId, summarizer, activeTurnId: 'downshift',
        history: [SYSTEM, { role: 'user', content: 'Continue\r\n  exactly.', addomHistory: { turnId: 'downshift' } }],
        providerId: 'ollama', model: 'small-fixture', modelLimit: 30000, authMethod: 'api_key', apiKey: '',
        contextBudget: { modelWindowTokens: 32000, outputReserveTokens: 2000 },
        summaryModelLimits: { inputTokens: 32000, outputTokens: 1800 }, retryWait: async () => {} })
      assert.equal(result.status, 'ready', JSON.stringify(result.compaction?.reason))
      assert.ok(summaryRequests.length && summaryRequests.every(r => r.providerId === 'ollama'), 'the smaller route writes the summary')
      s.history = s.history.filter(row => row.addomHistory?.turnId !== 'downshift')
      recorded.downshift = { summaryRequests, outgoing: [result.outgoingRequest] }
      s.budget = { modelWindowTokens: 32000, outputReserveTokens: 2000 } // a checkpoint restores on the window it was cut for
      await capture(points, 'after_downshift_c22')
      s.budget = BUDGET
      continue
    }
    commit(prepareContextCheckpoint({ threadId: s.threadId }), `Summary through checkpoint ${n}.`, route)
    if ([1, 10, 20, 30].includes(n)) await capture(points, `c${n}`)
    if ([10, 20, 30].includes(n)) {
      lateSources(n)
      await capture(points, `late_after_c${n}`)
    }
  }
  await capture(points, 'final_c32')
  const head = loadContextCheckpoint({ threadId: s.threadId })
  assert.ok(head.gapTotals.codes.source_archive_bytes_unavailable > 0, 'a missing attachment is a disclosed gap')
  return { points, recorded }
}

function labels() {
  const db = getDb(), map = new Map()
  const threads = db.prepare('SELECT id FROM chat_threads ORDER BY rowid').all()
  threads.forEach((row, n) => map.set(row.id, `<thread:${n + 1}>`))
  for (const row of threads) {
    db.prepare('SELECT id FROM continuity_checkpoints WHERE thread_id=? ORDER BY created_at, rowid').all(row.id)
      .forEach((cp, n) => map.set(cp.id, `<checkpoint:${n + 1}>`))
  }
  return map
}
function normalize(value, map) {
  let text = JSON.stringify(value)
  text = text.split(JSON.stringify(scratch).slice(1, -1)).join('<scratch>').split(scratch).join('<scratch>')
  for (const [id, label] of map) text = text.split(id).join(label)
  return JSON.parse(text)
}

test('a 32-checkpoint chain restores to the recorded provider requests on every route, before and after restart', async () => {
  const captured = await runChain()
  const db = getDb()
  const checkpoints = db.prepare('SELECT COUNT(*) n FROM continuity_checkpoints WHERE thread_id=?').get(s.threadId).n
  assert.ok(checkpoints >= 32, `at least 32 checkpoints (${checkpoints})`)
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

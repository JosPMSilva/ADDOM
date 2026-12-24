import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readFile } from '../../src/main/tools/file-tools.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createEmptyLiveExecutionState, upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { hasUnresolvedExecutionFailures, recoveredExecutionFailures, summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'
import { reducePersistedTimelineRecords } from '../../src/renderer/store/chat/timeline-execution-event-adapter.mjs'
import { applyHydratedToolResultActivity } from '../../src/renderer/store/chat/timeline-hydration-tool-result.mjs'

test('a missing file read carries a structured code through the executor', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-read-probe-'))
  try {
    await assert.rejects(readFile(root, { path: 'missing.txt' }), { code: 'file_not_found' })
    const execution = await executeApprovedToolStep({
      tc: { name: 'read_file' }, toolInput: { path: 'missing.txt' }, projectFolder: root,
      loop: { abortController: new AbortController() },
      helpers: { executeTool: async () => { throw Object.assign(new Error('localized missing file'), { code: 'file_not_found' }) }, isAbortError: () => false },
    })
    assert.equal(execution.toolErrorCode, 'file_not_found')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

function outcomes({ code = 'file_not_found', readPath = 'notes/new.txt', writePath = readPath, changeType = 'created', writeFailed = false, writeFirst = false, patch = false } = {}) {
  const calls = [
    { tc: { name: 'read_file' }, toolInput: { path: readPath }, isError: true, toolErrorCode: code, result: 'localized error' },
    { tc: { name: patch ? 'apply_patch' : 'write_file' }, toolInput: patch ? { patch: '*** Add File: notes/other.txt\n+x\n*** Add File: notes/new.txt\n+y' } : { path: writePath }, isError: writeFailed, result: 'written',
      ...(patch ? { writeArtifactChanges: [{ filePath: 'notes/other.txt', changeType: 'created' }, { filePath: writePath, changeType }] } : { writeArtifactMeta: { filePath: writePath, changeType } }) },
  ]
  if (writeFirst) calls.reverse()
  return calls.map((call, index) => {
    let payload
    recordToolStepOutcome({ ...call, toolEventInput: call.toolInput, decision: 'approved',
      threadId: 'thread', turnId: 'turn', stepId: `step-${index}`, finishedAt: index + 1,
      send: (channel, value) => { if (channel === 'chat:tool-result') payload = value },
    })
    return payload
  })
}

function itemsFor(results) {
  const state = results.reduce((state, result) => upsertLiveExecutionActivity(state, {
    ...result, id: result.stepId, type: 'result', eventKind: 'tool_result',
  }), createEmptyLiveExecutionState())
  return buildExecutionStreamItems(state.turnsById.turn, {}, { collapseSettled: false })
}

test('a missing read followed by creation recovers the header and keeps the failed step', () => {
  const results = outcomes()
  assert.equal(results[0].failureReasonCode, 'file_not_found')
  const items = itemsFor(results)
  assert.equal(items[0].state, 'failed', 'expanded evidence must retain the attempt')
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  assert.doesNotMatch(summarizeExecutionActions({ items, t: (_key, options) => options.defaultValue }), /Failed to read/)
})

test('non-not-found read failures stay unresolved while not-found misses do not', () => {
  assert.equal(hasUnresolvedExecutionFailures({ items: itemsFor(outcomes({ code: 'EACCES' })) }), true)
  for (const options of [{ writePath: 'notes/other.txt' }, { changeType: 'modified' }, { writeFirst: true }]) {
    assert.equal(hasUnresolvedExecutionFailures({ items: itemsFor(outcomes(options)) }), false, JSON.stringify(options))
  }
  assert.equal(hasUnresolvedExecutionFailures({ items: itemsFor(outcomes({ writeFailed: true })) }), true)
})

test('structured not-found inspection failures stay visible but do not fail the turn', () => {
  const toolNames = ['search_code', 'find_files', 'list_directory', 'read_file', 'view_file_range']
  const state = toolNames.reduce((current, toolName, index) => upsertLiveExecutionActivity(current, {
    id: `not-found-${index}`, stepId: `not-found-${index}`, sessionId: `not-found-${index}`, type: 'result', eventKind: 'tool_result', turnId: 'turn-not-found',
    toolName, toolInput: { path: 'missing.txt', query: 'missing' }, isError: true,
    failureClass: 'NOT_FOUND', failureReasonCode: 'not_found',
  }), createEmptyLiveExecutionState())
  const items = buildExecutionStreamItems(state.turnsById['turn-not-found'], {}, { collapseSettled: false })

  assert.equal(items.length, toolNames.length)
  assert.ok(items.every((item) => item.state === 'failed'))
  assert.deepEqual(items.map((item) => item.toolName), toolNames)
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
})

test('inspection-required refusal recovers only after a same-target read and edit', () => {
  const activity = (id, toolName, toolInput, isError = false) => ({
    id, stepId: id, sessionId: id, type: 'result', eventKind: 'tool_result', turnId: 'turn-inspection', toolName, toolInput, isError,
    ...(isError ? { failureClass: 'FILE_INSPECTION_REQUIRED', failureStage: 'pre_execution_guard', failureReasonCode: 'inspection_required' } : {}),
  })
  const state = [
    activity('refused', 'edit_file', { path: 'src/target.mjs' }, true),
    activity('read', 'read_file', { path: 'src/target.mjs' }),
    activity('edit', 'edit_file', { path: 'src/target.mjs' }),
  ].reduce(upsertLiveExecutionActivity, createEmptyLiveExecutionState())
  const items = buildExecutionStreamItems(state.turnsById['turn-inspection'], {}, { collapseSettled: false })

  assert.equal(items[0].failureClass, 'FILE_INSPECTION_REQUIRED')
  assert.equal(items[0].failureStage, 'pre_execution_guard')
  assert.equal(items[0].toolInput.path, 'src/target.mjs')
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
})

test('recovery also survives hydration of the stored tool results', () => {
  const records = outcomes().map((meta, index) => ({ kind: 'tool_result', eventId: index + 1, createdAt: index + 1, turnId: 'turn', content: 'localized result', meta }))
  const state = reducePersistedTimelineRecords(records)
  const items = buildExecutionStreamItems(state.turnsById.turn, {}, { collapseSettled: false })
  assert.equal(items[0].failureReasonCode, 'file_not_found')
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
})

test('legacy events retain structured recovery evidence', () => {
  const events = outcomes().map(activity => ({ kind: 'tool_result', sessionId: activity.stepId, activity }))
  assert.equal(hasUnresolvedExecutionFailures({ events }), false)
  assert.doesNotMatch(summarizeExecutionActions({ events, t: (_key, options) => options.defaultValue }), /Failed to read/)
})

test('a missing read is marked recovered only when its exact path is later created', () => {
  const results = outcomes({ patch: true })
  const items = itemsFor(results)
  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  assert.equal(recoveredExecutionFailures(items).has(items[0]), true)
  const records = results.map((meta, index) => ({ kind: 'tool_result', eventId: index + 1, createdAt: index + 1, turnId: 'turn', content: 'result', meta }))
  const hydrated = reducePersistedTimelineRecords(records)
  assert.equal(hasUnresolvedExecutionFailures({ items: buildExecutionStreamItems(hydrated.turnsById.turn, {}, { collapseSettled: false }) }), false)
  const mismatchItems = itemsFor(outcomes({ patch: true, writePath: 'notes/different.txt' }))
  assert.equal(hasUnresolvedExecutionFailures({ items: mismatchItems }), false, 'the structured not-found read miss is not a turn failure')
  assert.equal(recoveredExecutionFailures(mismatchItems).has(mismatchItems[0]), false)
})

test('production tool-result hydration retains the missing-read code and all created paths', () => {
  for (const patch of [false, true]) {
    const hydrated = outcomes({ patch }).map(meta => {
      const activity = { stepId: meta.stepId, turnId: meta.turnId, finishedAt: meta.finishedAt }
      applyHydratedToolResultActivity(activity, meta, 'localized result')
      return activity
    })
    assert.equal(hydrated[0].failureReasonCode, 'file_not_found')
    assert.equal(hasUnresolvedExecutionFailures({ items: itemsFor(hydrated) }), false)
  }
})

test('a live result hands on the failure facts the recovery rule reads', async () => {
  const bridge = await fs.readFile(path.resolve('src/renderer/components/ChatEventBridge.jsx'), 'utf8')
  const start = bridge.indexOf('safeSub(chatApi.onToolResult')
  const handler = bridge.slice(start, bridge.indexOf("'onToolResult')", start))
  for (const field of ['failureClass', 'failureStage', 'failureReasonCode']) {
    assert.equal(handler.match(new RegExp(`\\b${field},`, 'g'))?.length, 2, `${field} is read from the event and passed on`)
  }
})

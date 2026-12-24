import '../helpers/network-guard.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-export-tool-evidence-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, exportThread, importThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { toolCaptureMetadata, validToolCapture } = await import('../../src/main/chat/tool-message-capture.mjs')
const { replayNativeToolHistory } = await import('../../src/main/chat/native-tool-capture.mjs')
const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

const options = { providerId: 'openai', model: 'gpt-5.4', producerId: 'ordinary_tool' }
const turnId = 'native-tool-turn'

function threadWithNativeToolTurn(name, toolPath, reasoningText = () => 'Retained reasoning') {
  const dir = path.join(root, name)
  fs.mkdirSync(dir)
  const { project, activeThread } = registerProject(dir)
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId, providerId: 'openai' })
  const call = buildAssistantToolUseMessage('', [{ id: 'c_native', name: 'read_file', input: { path: toolPath(project.path) } }], {
    providerReasoningParts: [{ type: 'reasoning', text: reasoningText(project.path), providerOptions: {
      openai: { itemId: 'rs_probe', reasoningEncryptedContent: 'OPAQUE_RETAINED_REASONING' } } }],
  })
  writer.persistTimelineEvent('tool_pending', { role: 'assistant', content: 'Reading notes.',
    meta: { ...toolCaptureMetadata(call, options), stepId: 'native-step', toolCallId: 'c_native' } })
  writer.persistTimelineEvent('tool_result', { role: 'assistant', content: 'Notes body', meta: {
    ...toolCaptureMetadata(buildToolResultMessage('c_native', 'read_file', 'Notes body', false), options),
    toolCallId: 'c_native', toolName: 'read_file', stepId: 'native-step', decision: 'approved', isError: false } })
  writer.persistTimelineEvent('assistant_message', { role: 'assistant', content: 'Done.' })
  writer.commitTurnState('completed')
  return { project, threadId: activeThread.id }
}

function replayed(threadId) {
  const restored = restorePersistedToolHistory(threadId, [{ role: 'assistant', content: 'Done.', addomHistory: { turnId } }], options)
  const calls = restored.flatMap(row => Array.isArray(row.content) ? row.content.filter(part => part.type === 'tool-call') : [])
  const reasoning = replayNativeToolHistory(restored, options)
    .flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === 'reasoning') : [])
  return { calls, reasoning }
}

function pendingSource(threadId) {
  return getDb().prepare('SELECT source_json, gaps_json FROM continuity_event_sources WHERE thread_id=?').all(threadId)
    .map(row => ({ source: JSON.parse(row.source_json), gaps: JSON.parse(row.gaps_json) }))
    .find(row => row.source.kind === 'tool_pending')
}

test('an exported chat carries its tool evidence, so the imported chat replays the same calls and reasoning', async () => {
  const { project, threadId } = threadWithNativeToolTurn('relative', () => 'notes.txt')
  assert.equal(replayed(threadId).reasoning.length, 1)
  const imported = await importThread(project.id, await exportThread(threadId))
  const { source, gaps } = pendingSource(imported.thread.id)
  assert.ok(validToolCapture(source.meta.contextEvidence))
  assert.ok(source.meta.contextEvidence.native)
  assert.deepEqual(gaps, [])
  const { calls, reasoning } = replayed(imported.thread.id)
  assert.equal(calls.length, 1)
  assert.equal(reasoning.length, 1)
})

test('a tool call naming a local path replays as a valid project-relative call with its reasoning', async () => {
  const { project, threadId } = threadWithNativeToolTurn('absolute', root => path.join(root, 'notes.txt'))
  const exported = await exportThread(threadId)
  assert.equal(JSON.stringify(exported).includes(JSON.stringify(project.path).slice(1, -1)), false)
  const imported = await importThread(project.id, exported)
  const { source, gaps } = pendingSource(imported.thread.id)
  assert.ok(validToolCapture(source.meta.contextEvidence))
  assert.ok(validToolCapture(source.meta.modelHistorySnapshot))
  assert.equal(source.meta.contextEvidence.message.content.find(part => part.type === 'tool-call').input.path, 'notes.txt')
  assert.deepEqual(gaps, [])
  const { calls, reasoning } = replayed(imported.thread.id)
  assert.equal(calls.length, 1)
  assert.equal(reasoning.length, 1)
})

test('provider parts that name a local path stay behind verbatim, disclosed, and the neutral call still replays', async () => {
  const { project, threadId } = threadWithNativeToolTurn('native-path', root => path.join(root, 'notes.txt'), root => `Look in ${root}`)
  const exported = await exportThread(threadId)
  assert.equal(JSON.stringify(exported).includes(JSON.stringify(project.path).slice(1, -1)), false)
  const imported = await importThread(project.id, exported)
  const { source, gaps } = pendingSource(imported.thread.id)
  assert.ok(validToolCapture(source.meta.contextEvidence))
  assert.equal(source.meta.contextEvidence.native, undefined)
  assert.equal(source.meta.contextEvidence.nativeReasoning.state, 'not_portable')
  assert.deepEqual(gaps.map(gap => gap.code), ['native_evidence_not_portable'])
  const { calls, reasoning } = replayed(imported.thread.id)
  assert.equal(calls.length, 1)
  assert.equal(reasoning.length, 0)
})

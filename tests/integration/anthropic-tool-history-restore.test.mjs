import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-anthropic-tool-history-'))
const previousProfile = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')

test.after(() => {
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

const route = { providerId: 'anthropic', model: 'claude-haiku-5-5' }

function seedToolTurn(threadId) {
  const turnId = 'earlier-turn', call = { id: 'toolu_fixture', name: 'read_file', input: { path: 'tides.json' } }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content: 'Read tides.json.' })
  appendEvent(threadId, { kind: 'tool_pending', role: 'assistant', turnId, content: '',
    meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [call]), route) } })
  const result = '{ "lowTides": ["00:04", "12:20"] }'
  appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId, content: result, meta: { toolName: call.name, toolInput: call.input,
    isError: false, contextEvidence: modelToolEvidence(buildToolResultMessage(call.id, call.name, result, false), route) } })
  const final = appendEvent(threadId, { kind: 'assistant_final', role: 'assistant', turnId, content: 'Porto' })
  return [
    { role: 'user', content: 'Read tides.json.', addomHistory: { turnId } },
    { role: 'assistant', content: 'Porto', addomHistory: { turnId, providerId: route.providerId, sourceEventId: final.eventId } },
    { role: 'user', content: 'Quote lowTides without new tools.', addomHistory: { turnId: 'next-turn' } },
  ]
}

test('Anthropic API resends earlier turns\' tool calls and results', async () => {
  const projectFolder = path.join(profile, 'project')
  fs.mkdirSync(projectFolder)
  const opened = registerProject(projectFolder)
  const round = await buildChatStreamRoundContext({
    ...route, activeTurnId: 'next-turn', settings: {}, tools: { read_file: {} },
    activeProjectId: opened.project.id, activeThreadId: opened.activeThread.id, effectiveProjectFolder: projectFolder,
    sourceHistoryMessages: seedToolTurn(opened.activeThread.id),
  })
  assert.equal(round.ok, true)
  const parts = round.history.flatMap(message => Array.isArray(message.content) ? message.content : [])
  assert.ok(parts.some(part => part.type === 'tool-call' && part.toolCallId === 'toolu_fixture'), 'the earlier tool call is replayed')
  const result = parts.find(part => part.type === 'tool-result' && part.toolCallId === 'toolu_fixture')
  assert.ok(result, 'the earlier tool result is replayed')
  assert.match(JSON.stringify(result.output), /12:20/)
})

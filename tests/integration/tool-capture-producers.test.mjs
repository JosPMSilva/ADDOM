import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { restorePersistedToolHistory } from '../../src/main/chat/persisted-tool-history.mjs'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tool-producers-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
test('ordinary producer captures oversized calls in durable history even when the bounded display snapshot is absent', () => {
  const { project, activeThread } = registerProject(path.join(folder, 'large'))
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId: 'old' })
  const input = { value: 'data:application/octet-stream;base64,' + 'A'.repeat(300000) }
  const tc = { id: 'large-call', name: 'fixture_tool', input }
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: activeThread.id, activeTurnId: 'old', providerId: 'deepseek', model: 'fixture',
    persistTimelineEvent: writer.persistTimelineEvent, history: [], loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'FULL_PRODUCER_RESULT', decision: 'approved', threadId: activeThread.id,
    turnId: 'old', providerId: 'deepseek', model: 'fixture', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  closeDb()
  const history = restorePersistedToolHistory(activeThread.id, [{ role: 'assistant', content: 'Done', addomHistory: { turnId: 'old' } }],
    { providerId: 'deepseek', model: 'fixture' })
  assert.equal(history[0].content[0].input.value, input.value)
  assert.equal(history[1].content[0].output.value, 'FULL_PRODUCER_RESULT')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { finalizeRoundWithoutTools } from '../../src/main/chat/chat-turn-events.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { finalMessageMetaFromPayload } from '../../src/renderer/components/chat/chat-event-bridge-final-message.mjs'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-final-identity-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const previousStorage = globalThis.localStorage, storage = new Map()
globalThis.localStorage = { getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { applyPersistedToolHistory, restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
test.after(async () => { await closeViteSsrLoader(); closeDb(); globalThis.localStorage = previousStorage; fs.rmSync(scratch, { recursive: true, force: true }) })
const route = { providerId: 'deepseek', model: 'deepseek-flash' }

test('equal final text cannot select another source event; source identity survives presentation changes', () => {
  const threadId = registerProject(path.join(scratch, 'equal')).activeThread.id, turnId = 'same-turn'
  for (const suffix of ['A', 'B']) {
    const writer = createCanonicalRootEventWriter({ threadId, turnId, assistantMessageId: suffix, ...route })
    writer.persistTimelineEvent('assistant_message', { role: 'assistant', content: 'Identical final text.',
      meta: { ...route, providerHistoryParts: [{ type: 'reasoning', text: `NATIVE_${suffix}` }, { type: 'text', text: 'Identical final text.' }] } })
  }
  closeDb()
  const sources = readContinuitySources({ threadId }).sources
  const row = (sourceEventId, content = 'Identical final text.', role = 'assistant') => ({ role, content, addomHistory: { turnId, sourceEventId } })
  for (const content of ['Identical final text.', 'Presentation changed.']) {
    const [restored] = applyPersistedToolHistory([row(sources[1].eventId, content)], sources, route)
    assert.ok(JSON.stringify(restored).includes('NATIVE_B'))
    assert.ok(!JSON.stringify(restored).includes('NATIVE_A'))
  }
  for (const history of [[row(undefined)], [row(999999)], [row(sources[1].eventId, 'Identical final text.', 'user')],
    [{ ...row(sources[1].eventId), addomHistory: { turnId: 'different-turn', sourceEventId: sources[1].eventId } }]]) {
    assert.deepEqual(applyPersistedToolHistory(history, sources, route), history, 'no source match must leave neutral history intact')
  }
})

for (const reload of [false, true]) test(`final source id travels through ${reload ? 'reload hydration' : 'live final delivery'} and renderer submission into native replay`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, `transport-${reload}`))
  const threadId = activeThread.id, turnId = 'final'
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  store.setState(store.getInitialState(), true)
  store.getState().setActiveThread(threadId)
  const id = store.getState().addAssistantPlaceholder({ threadId })
  let delivered
  const writer = createCanonicalRootEventWriter({ threadId, projectId: project.id, turnId, assistantMessageId: id, ...route,
    send: (channel, payload) => { if (channel === 'chat:done') delivered = payload } })
  finalizeRoundWithoutTools({ assistantText: 'Final answer.', assistantMessageId: id,
    assistantHistoryParts: [{ type: 'reasoning', text: 'EXACT_FINAL_REASONING  ' }, { type: 'text', text: 'Final answer.' }],
    ...route, threadId, turnId, commitFinalTurn: writer.commitFinalTurn })
  closeDb()
  const timeline = listTimeline(threadId, { limit: 50 }), sourceId = timeline.find(row => row.kind === 'assistant_message').eventId
  if (reload) store.getState().hydrateFromTimeline(timeline, { threadId })
  else {
    assert.equal(delivered.sourceEventId, sourceId)
    store.getState().setStreamMeta(id, { threadId, turnId })
    store.getState().finalizeMessage(id, delivered.full, finalMessageMetaFromPayload(delivered, threadId))
  }
  let submitted
  assert.equal(executeSendMessage({ rawContent: 'Next request.', selectedProvider: route.providerId, selectedModel: route.model,
    activeThreadId: threadId, activeProjectId: project.id, getChatState: store.getState,
    addUserMessage: () => 'next', chatStream: (_provider, _model, messages) => { submitted = messages } }), true)
  assert.equal(submitted.find(row => row.role === 'assistant').addomHistory.sourceEventId, sourceId)
  const restored = restorePersistedToolHistory(threadId, submitted, route)
  let wire
  const model = createOpenAICompatible({ name: 'deepseek', apiKey: 'synthetic', baseURL: 'https://fixture.invalid',
    fetch: async (_url, init) => { wire = JSON.parse(init.body); throw new Error('fixture transport stopped') } })(route.model)
  const messages = resolveProviderModelTransform({ providerId: route.providerId, modelId: route.model }).normalizeMessages({ messages: restored })
  await assert.rejects(generateText({ model, messages, allowSystemInMessages: true, maxRetries: 0 }), /fixture transport stopped/)
  assert.equal(wire.messages.find(row => row.role === 'assistant').reasoning_content, 'EXACT_FINAL_REASONING  ')
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { executeProviderModelStream } from '../../src/main/chat/chat-stream-model-step.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

for (const providerId of ['anthropic', 'deepseek', 'openrouter', 'ollama', 'lmstudio']) {
  test(`${providerId} delivers text before the tool-capable stream settles`, async () => {
    const sent = []
    let finish
    const result = executeProviderModelStream({
      providerId, tools: { read_file: {} }, activeThreadId: 'thread', activeTurnId: 'turn',
      send: (channel, payload) => sent.push({ channel, payload }),
      createStreamWithTools: async (_provider, _key, _history, _options, onChunk) => {
        onChunk('First live text.')
        return new Promise((resolve) => { finish = resolve })
      },
    })
    await Promise.resolve()
    assert.equal(sent.find((event) => event.channel === 'chat:chunk')?.payload.chunk, 'First live text.')
    finish({ text: 'First live text.', toolCalls: [] })
    await result
    assert.equal(sent.filter((event) => event.channel === 'chat:chunk').length, 1, 'settlement must not duplicate the text')
  })
}

test('a tool call persists pre-tool prose as commentary without wiping streamed chunks', async () => {
  const sent = []
  const persisted = []
  const result = await executeProviderModelStream({
    providerId: 'deepseek', tools: { read_file: {} }, activeThreadId: 'thread', activeTurnId: 'turn',
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, ...payload }),
    createStreamWithTools: async (_provider, _key, _history, _options, onChunk) => {
      onChunk('I will read the file.')
      return { text: 'I will read the file.', toolCalls: [{ id: 'read', name: 'read_file' }] }
    },
  })
  assert.equal(sent.filter((event) => event.channel === 'chat:chunk').length, 1)
  assert.equal(sent.some((event) => event.channel === 'chat:chunk' && typeof event.payload.replaceText === 'string'), false)
  assert.equal(result.commentaryBuffer, 'I will read the file.')
  assert.equal(result.unphasedTextClassified, true)
  assert.ok(persisted.some((event) => event.kind === 'execution_commentary_chunk' && event.content === result.commentaryBuffer))
})

for (const name of ['AbortError', 'Error']) {
  test(`${name} retains already delivered text for terminal handling and reload`, async () => {
    const persisted = []
    const failure = Object.assign(new Error('interrupted'), { name })
    await assert.rejects(executeProviderModelStream({
      providerId: 'anthropic', tools: { read_file: {} }, activeThreadId: 'thread', activeTurnId: 'turn',
      activeAssistantMessageId: 'reply',
      persistTimelineEvent: (kind, payload) => persisted.push({ eventId: persisted.length + 1, turnId: 'turn', kind, ...payload }),
      createStreamWithTools: async (_provider, _key, _history, _options, onChunk) => {
        onChunk('Partial answer.')
        throw failure
      },
    }), failure)
    assert.equal(failure.partialAssistantText, 'Partial answer.')
    if (name === 'AbortError') {
      const hydrated = mapTimelineFromPersistedEvents(persisted)
      assert.equal(hydrated.messages.find((message) => message.id === 'reply')?.content, 'Partial answer.')
    }
  })
}

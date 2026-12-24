import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'

test.afterEach(__resetSharedStreamTextForTests)
const adapter = {
  buildModel: () => ({ id: 'fixture' }),
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: ({ messages, modelId }) => ({ eligible: false, messages, modelId }),
}

for (const failure of ['silent', 'socket']) {
  test(
    `a ${failure} stream settles even when SDK promises ignore abort and preserves partial text`,
    { timeout: 2000 },
    async () => {
      const socketError = Object.assign(new Error('Connection reset during reply'), { code: 'ECONNRESET' })
      let attempts = 0
      __setSharedStreamTextForTests(async ({ onChunk, onError }) => {
        attempts += 1
        onChunk({ chunk: { type: 'text-delta', delta: 'Partial fixture answer.' } })
        if (failure === 'socket') setImmediate(() => onError({ error: socketError }))
        return { text: new Promise(() => {}), toolCalls: new Promise(() => {}) }
      })
      let caught
      await assert.rejects(
        createSharedStreamWithTools({
          adapter,
          providerId: 'lmstudio',
          apiKey: 'synthetic-test-key',
          messages: [{ role: 'user', content: 'Fixture request.' }],
          options: { model: 'fixture', streamIdleTimeoutMs: 30, streamTimeoutMs: 100 },
        }),
        (error) => {
          caught = error
          return failure === 'silent' ? error.streamStale === true : error === socketError
        },
      )
      assert.equal(attempts, 1)
      assert.equal(caught.partialAssistantText, 'Partial fixture answer.')
      let persisted
      emitStreamFailure({
        outerErr: caught,
        commitFailureTurn: (value) => {
          persisted = value
        },
      })
      assert.equal(persisted.errorMeta.partialAssistantText, 'Partial fixture answer.')
      assert.equal(persisted.errorPayload.partialAssistantText, 'Partial fixture answer.')
    },
  )
}

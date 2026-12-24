import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getChatStreamPrereqError,
  getChatStreamPrereqFailure,
} from '../../src/main/chat/chat-stream-guards.mjs'

test('chat stream prereq guard blocks unsupported adapter availability before runtime execution starts', () => {
  const input = {
    providerId: 'openai',
    modelId: 'custom-openai-model',
    messages: [{ role: 'user', content: 'hi' }],
    apiKey: 'sk-test',
    isLocal: false,
    adapterProfile: {
      availability: {
        status: 'unsupported',
        selectionState: 'unsupported',
        requiresKey: true,
        configured: true,
      },
    },
  }
  const failure = getChatStreamPrereqFailure(input)
  const error = getChatStreamPrereqError(input)

  assert.equal(failure?.errorClass, 'capability_unsupported')
  assert.equal(failure?.canonicalErrorClass, 'capability_unsupported')
  assert.equal(
    error,
    'ADDOM does not currently support openai:custom-openai-model through the curated compatibility engine.',
  )
})

test('chat stream prereq guard blocks unconfigured curated models from adapter availability state', () => {
  const input = {
    providerId: 'gemini',
    modelId: 'gemini-2.5-pro',
    messages: [{ role: 'user', content: 'hi' }],
    apiKey: '',
    isLocal: false,
    adapterProfile: {
      availability: {
        status: 'verified',
        selectionState: 'curated',
        requiresKey: true,
        configured: false,
      },
    },
  }
  const failure = getChatStreamPrereqFailure(input)
  const error = getChatStreamPrereqError(input)

  assert.equal(failure?.errorClass, 'missing_prerequisite')
  assert.equal(failure?.canonicalErrorClass, 'missing_prerequisite')
  assert.equal(error, 'No API key for gemini. Add it in Settings.')
})

test('chat stream prereq guard still allows configured curated models', () => {
  const error = getChatStreamPrereqError({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-4-6',
    messages: [{ role: 'user', content: 'hi' }],
    apiKey: 'sk-test',
    isLocal: false,
    adapterProfile: {
      availability: {
        status: 'verified',
        selectionState: 'curated',
        requiresKey: true,
        configured: true,
      },
    },
  })

  assert.equal(error, '')
})

test('chat stream prereq guard does not reject generic non-curated models solely from unknown availability', () => {
  const error = getChatStreamPrereqError({
    providerId: 'openai',
    modelId: 'custom-openai-model',
    messages: [{ role: 'user', content: 'hi' }],
    apiKey: 'sk-test',
    isLocal: false,
    adapterProfile: {
      availability: {
        status: 'unknown',
        selectionState: 'generic',
        requiresKey: true,
        configured: true,
      },
    },
  })

  assert.equal(error, '')
})


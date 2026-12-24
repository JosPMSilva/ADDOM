import test from 'node:test'
import assert from 'node:assert/strict'
import useChatStore from '../../src/renderer/store/useChatStore.js'
import { createEmptyThreadSession, buildThreadSelectionState } from '../../src/renderer/store/chat/thread-session-store-utils.mjs'

test('provider hops remember each thread’s model without leaking another thread’s choice', () => {
  const original = useChatStore.getState()
  useChatStore.setState({
    providers: [
      { id: 'openai', defaultModel: 'gpt-5.6-sol' },
      { id: 'anthropic', defaultModel: 'claude-sonnet-5' },
    ],
    activeThreadId: 'luna-thread',
    ...createEmptyThreadSession({ selectedProvider: 'openai', selectedModel: 'gpt-6-luna' }),
    threadStateById: {},
  })
  try {
    useChatStore.getState().setSelectedProvider('anthropic')
    useChatStore.getState().setSelectedModel('claude-haiku-5-5')
    useChatStore.setState(buildThreadSelectionState(useChatStore.getState(), 'other-thread'))
    useChatStore.getState().setSelectedProvider('openai')
    useChatStore.getState().setSelectedModel('gpt-6.1-sol')
    useChatStore.setState(buildThreadSelectionState(useChatStore.getState(), 'luna-thread'))
    useChatStore.getState().setSelectedProvider('openai')
    assert.equal(useChatStore.getState().selectedModel, 'gpt-6-luna')
    useChatStore.getState().setSelectedProvider('anthropic')
    assert.equal(useChatStore.getState().selectedModel, 'claude-haiku-5-5')
    useChatStore.setState(buildThreadSelectionState(useChatStore.getState(), 'other-thread'))
    assert.equal(useChatStore.getState().selectedModel, 'gpt-6.1-sol')
  } finally {
    useChatStore.setState(original)
  }
})

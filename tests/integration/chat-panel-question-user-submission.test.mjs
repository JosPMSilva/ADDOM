import test from 'node:test'
import assert from 'node:assert/strict'

import {
  executeSendMessage,
  submitQuestionUserAnswer,
} from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

test('submitQuestionUserAnswer preserves local question_user behavior via a new user turn', async () => {
  const calls = {
    sendMessage: [],
    respondQuestionUser: [],
    clearPendingQuestionUser: [],
    setPendingQuestionUser: [],
    notices: [],
  }

  const sent = await submitQuestionUserAnswer({
    request: {
      header: 'Need a choice',
      question: 'Which stack?',
      options: [{ id: 'opt_1', label: 'Node' }],
      source: 'local_tool',
      answerMode: 'new_user_turn',
      originMode: 'plan',
      threadId: 'thread_local',
      turnId: 'turn_local',
    },
    answer: 'Node',
    selectedOptionId: 'opt_1',
    activeThreadId: 'thread_local',
    sendMessage: (content, mode) => {
      calls.sendMessage.push({ content, mode })
      return true
    },
    respondQuestionUser: async (payload) => {
      calls.respondQuestionUser.push(payload)
      return {}
    },
    clearPendingQuestionUser: (options) => {
      calls.clearPendingQuestionUser.push(options)
    },
    setPendingQuestionUser: (payload, options) => {
      calls.setPendingQuestionUser.push({ payload, options })
    },
    pushNotice: (notice) => {
      calls.notices.push(notice)
    },
  })

  assert.equal(sent, true)
  assert.deepEqual(calls.sendMessage, [{ content: 'Node', mode: 'plan' }])
  assert.deepEqual(calls.respondQuestionUser, [])
  assert.deepEqual(calls.clearPendingQuestionUser, [{ threadId: 'thread_local' }])
  assert.deepEqual(calls.setPendingQuestionUser, [])
  assert.deepEqual(calls.notices, [])
})

test('executeSendMessage allows interrupt-and-replace sends while a turn is already streaming', () => {
  const calls = []
  const sent = executeSendMessage({
    rawContent: 'Replace the current run with this instruction.',
    isStreaming: true,
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.4',
    activeThreadId: 'thread_replace',
    projectFolder: process.cwd(),
    permissionMode: 'ask',
    addUserMessage: () => 'turn_replace',
    addAssistantPlaceholder: () => 'assistant_replace',
    setAttachedImages: () => {},
    getChatState: () => ({ messages: [], planState: {} }),
    chatStream: (...args) => calls.push(args),
  })

  assert.equal(sent, true)
  assert.equal(calls.length, 1)
})

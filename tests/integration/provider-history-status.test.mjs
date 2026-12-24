import test from 'node:test'
import assert from 'node:assert/strict'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'

test('later provider requests exclude application errors and never replay stopped actions as completed replies', () => {
  let history
  executeSendMessage({
    rawContent: 'No tools; B3-ok.',
    selectedProvider: 'deepseek',
    activeThreadId: 'thread',
    getChatState: () => ({
      messages: [
        { role: 'user', content: 'Run a command.' },
        {
          role: 'assistant',
          status: 'error',
          content: 'Error: No output was returned.',
          partialAssistantText: 'Will retry command.',
        },
        { role: 'assistant', status: 'cancelled', content: 'Running the stopped command.' },
        {
          role: 'assistant',
          status: 'done',
          content: 'Legacy partial\n\n[Stop requested. Stopping after current action.]',
        },
        { role: 'assistant', status: 'done', content: 'A valid reply about Error: syntax.' },
      ],
    }),
    chatStream: (_provider, _model, messages) => {
      history = messages
    },
  })
  assert.doesNotMatch(JSON.stringify(history), /No output/)
  assert.deepEqual(
    history.filter((message) => message.role === 'assistant').map((message) => message.content),
    ['Will retry command.', 'Running the stopped command.', 'Legacy partial\n\n[Stop requested. Stopping after current action.]', 'A valid reply about Error: syntax.'],
  )
  assert.equal(history.filter((message) => message.role === 'system').length, 0)
  const incomplete = history.filter((message) => message.addomHistory?.contextNotes?.length)
  assert.equal(incomplete.length, 2)
  for (const message of incomplete) assert.match(message.addomHistory.contextNotes.join('\n'), /interrupted/)
  assert.deepEqual(history.at(-1), { role: 'user', content: 'No tools; B3-ok.' })
})

test('failed attempts carry application context while persisted assistant and user text survive', () => {
  const failed = sanitizeHistoryMessageForModel({ role: 'assistant', status: 'failed', content: 'Transport error' })
  assert.equal(failed.content, '')
  assert.match(failed.addomHistory.contextNotes.join('\n'), /failed before replying/)
  assert.equal(
    sanitizeHistoryMessageForModel({ role: 'assistant', status: 'background_pending', content: 'Pending' }),
    null,
  )
  assert.equal(
    sanitizeHistoryMessageForModel({ role: 'assistant', status: 'interrupted', content: 'Partial action' }).role,
    'assistant',
  )
  assert.deepEqual(
    sanitizeHistoryMessageForModel({ role: 'user', content: '[Stop requested. Stopping after current action.]' }),
    { role: 'user', content: '[Stop requested. Stopping after current action.]' },
  )
  assert.equal(
    sanitizeHistoryMessageForModel({ role: 'assistant', content: 'The log says [Stop requested] in its output.' }).role,
    'assistant',
  )
})

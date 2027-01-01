import test from 'node:test'
import assert from 'node:assert/strict'

import {
  appendInjectedText,
  flushComposerDraftBeforeThreadChange,
} from '../../src/renderer/components/chat/use-chat-panel-composer-draft-state.mjs'

test('thread changes flush the owning composer draft before loading the next thread', () => {
  const calls = []
  assert.equal(flushComposerDraftBeforeThreadChange({
    currentThreadId: 'thread-a',
    nextThreadId: 'thread-b',
    clearScheduledDraftPersist: () => calls.push('clear'),
    persistComposerDraftNow: () => calls.push('persist-a'),
  }), true)
  assert.deepEqual(calls, ['clear', 'persist-a'])
})
test('initialization clears stale timers without writing an empty same-thread draft', () => {
  const calls = []
  assert.equal(flushComposerDraftBeforeThreadChange({
    currentThreadId: 'thread-a',
    nextThreadId: 'thread-a',
    clearScheduledDraftPersist: () => calls.push('clear'),
    persistComposerDraftNow: () => calls.push('persist'),
  }), false)
  assert.deepEqual(calls, ['clear'])
})

test('text added once is not added again, also after the user went on from it', () => {
  const text = 'Help me set up an automation. I want to'
  assert.equal(appendInjectedText('', text, 'once'), text)
  assert.equal(appendInjectedText(text, text, 'once'), text)
  assert.equal(appendInjectedText(`${text} check the links `, text, 'once'), `${text} check the links `)
  assert.equal(appendInjectedText('My own note', text, 'once'), `My own note\n\n${text}`)
  assert.equal(appendInjectedText(text, text, 'append'), `${text}\n\n${text}`)
})

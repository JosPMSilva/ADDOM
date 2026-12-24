import test from 'node:test'
import assert from 'node:assert/strict'
import { chatSelectionDraft } from '../../src/renderer/components/chat/chat-text-selection.mjs'
import useAppStore from '../../src/renderer/store/useAppStore.js'

test('selected chat text is appended literally to its own thread, never submitted or replacing a draft', () => {
  const text = '  selected **text**\n```js\nconst x = 1\n```\n'
  const payload = chatSelectionDraft(text, 'thread-a')
  assert.equal(payload.mode, 'append')
  assert.equal(payload.threadId, 'thread-a')
  assert.equal(payload.focusComposer, true)
  assert.deepEqual(payload.composerBlocks, [{ type: 'text', text }])
  assert.equal(payload.hiddenPrefix, undefined)
  useAppStore.getState().queueChatDraftInjection(payload)
  assert.deepEqual(useAppStore.getState().pendingChatDraftInjection.composerBlocks, [{ type: 'text', text }])
  useAppStore.getState().clearPendingChatDraftInjection()
})

test('an empty selection or a missing target thread cannot add a draft', () => {
  assert.equal(chatSelectionDraft(' \n ', 'thread-a'), null)
  assert.equal(chatSelectionDraft('text', ''), null)
})

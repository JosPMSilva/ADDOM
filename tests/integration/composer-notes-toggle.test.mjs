import test from 'node:test'
import assert from 'node:assert/strict'
import useAppStore from '../../src/renderer/store/useAppStore.js'

const reset = () => useAppStore.setState({
  activeThreadId: 'thread-a',
  chatCompanionViews: [],
  activeChatCompanion: '',
  chatCompanionAreaKeys: { top: '', bottom: '' },
  chatCompanionEmptyOpen: false,
  chatCompanionHiddenFocus: '',
})
const state = () => useAppStore.getState()
const notesKey = () => state().chatCompanionViews.find((view) => view.type === 'notes')?.key || ''

test('the Notes chip opens Notes, and a second click closes the tab and the panel it opened', () => {
  reset()
  state().toggleChatCompanionNotes()
  assert.ok(notesKey(), 'Notes tab opened')
  assert.equal(state().activeChatCompanion, notesKey())
  state().toggleChatCompanionNotes()
  assert.equal(notesKey(), '', 'Notes tab closed')
  assert.equal(state().activeChatCompanion, '')
  assert.equal(state().chatCompanionEmptyOpen, false, 'the panel closes instead of showing its empty state')
})

test('Notes behind another tab or in a hidden panel come to the front instead of closing', () => {
  reset()
  state().toggleChatCompanionNotes()
  const key = notesKey()
  state().openChatCompanionChanges({ scope: 'thread' })
  // Both tabs share the top area, so Notes is behind the other tab.
  assert.notEqual(state().activeChatCompanion, key)
  assert.ok(!Object.values(state().chatCompanionAreaKeys).includes(key))
  state().toggleChatCompanionNotes()
  assert.equal(state().activeChatCompanion, key, 'brought to the front')
  assert.ok(notesKey(), 'still open')
  // Another tab stays when Notes closes, and the panel stays open on it.
  state().toggleChatCompanionNotes()
  assert.equal(notesKey(), '')
  assert.ok(state().activeChatCompanion, 'the remaining tab is shown')

  reset()
  state().toggleChatCompanionNotes()
  state().toggleChatCompanionPanel()
  assert.equal(state().activeChatCompanion, '', 'panel hidden')
  state().toggleChatCompanionNotes()
  assert.equal(state().activeChatCompanion, notesKey(), 'a hidden Notes tab is shown, not closed')
})

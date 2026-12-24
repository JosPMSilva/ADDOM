import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createInitialEditorGroups,
  detachTabFromGroup,
  moveTabToGroup,
  normalizeEditorGroups,
  reorderTabInGroup,
  showTabInGroup,
} from '../../src/renderer/store/editor-groups.mjs'

const tabs = (...ids) => ids.map((id) => ({ id }))
const settle = (state) => ({ ...state, ...(normalizeEditorGroups(state) || {}) })

test('a new tab joins the focused group and becomes its active tab', () => {
  const state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b'), activeTab: 'b' })
  assert.deepEqual(state.groupTabs, { main: ['a', 'b'], side: [] })
  assert.equal(state.activeTab, 'b')
  assert.equal(state.focusedGroup, 'main')
})

test('showing a tab in the other group opens the split; both groups share the tab', () => {
  let state = settle({ ...createInitialEditorGroups(), tabs: tabs('a'), activeTab: 'a' })
  state = settle({ ...state, ...showTabInGroup(state, 'a', 'side') })
  assert.deepEqual(state.groupTabs, { main: ['a'], side: ['a'] })
  assert.equal(state.focusedGroup, 'side')
  assert.equal(state.activeTab, 'a')
})

test('activating a tab that only the other group holds moves focus there', () => {
  let state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b'), activeTab: 'b' })
  state = settle({ ...state, ...moveTabToGroup(state, 'b', 'main', 'side') })
  state = settle({ ...state, ...showTabInGroup(state, 'a', 'main') })
  assert.equal(state.focusedGroup, 'main')
  state = settle({ ...state, activeTab: 'b' })
  assert.equal(state.focusedGroup, 'side')
  assert.equal(state.groupActive.main, 'a')
})

test('closing the last tab on the right ends the split; emptying the left moves the right over', () => {
  let state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b'), activeTab: 'b' })
  state = settle({ ...state, ...moveTabToGroup(state, 'b', 'main', 'side') })
  assert.deepEqual(state.groupTabs, { main: ['a'], side: ['b'] })
  state = settle({ ...state, tabs: tabs('a'), activeTab: null })
  assert.deepEqual(state.groupTabs, { main: ['a'], side: [] })
  assert.equal(state.focusedGroup, 'main')
  assert.equal(state.activeTab, 'a')

  state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b'), activeTab: 'b' })
  state = settle({ ...state, ...moveTabToGroup(state, 'b', 'main', 'side') })
  state = settle({ ...state, tabs: tabs('b'), activeTab: state.activeTab })
  assert.deepEqual(state.groupTabs, { main: ['b'], side: [] })
})

test('a closed tab leaves its group and the group shows its last tab', () => {
  let state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b', 'c'), activeTab: 'c' })
  state = settle({ ...state, tabs: tabs('a', 'b'), activeTab: null })
  assert.equal(state.activeTab, 'b')
})

test('tabs reorder within their group', () => {
  const state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b', 'c'), activeTab: 'a' })
  assert.deepEqual(reorderTabInGroup(state, 'main', 'c', 0).groupTabs.main, ['c', 'a', 'b'])
  assert.equal(reorderTabInGroup(state, 'main', 'a', 0), null)
})

// A open on both sides, C shown on the right: closing A on the left keeps C on the right.
test('closing a tab shared by both groups leaves the other group showing its own file', () => {
  let state = settle({ ...createInitialEditorGroups(), tabs: tabs('a', 'b', 'c'), activeTab: 'a' })
  state = settle({ ...state, ...showTabInGroup(state, 'a', 'side') })
  state = settle({ ...state, ...showTabInGroup(state, 'c', 'side') })
  state = settle({ ...state, ...showTabInGroup(state, 'a', 'main') })
  assert.deepEqual([state.focusedGroup, state.groupActive.side], ['main', 'c'])
  state = settle({ ...state, ...detachTabFromGroup(state, 'a', 'main') })
  assert.deepEqual(state.groupTabs, { main: ['b', 'c'], side: ['a', 'c'] })
  assert.equal(state.groupActive.side, 'c', 'the right group still shows C')
  assert.equal(state.focusedGroup, 'main')
  assert.equal(state.activeTab, state.groupActive.main)
  assert.notEqual(state.activeTab, 'a')
})

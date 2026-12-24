import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CHAT_COMPANION_AREA_BOTTOM,
  CHAT_COMPANION_AREA_TOP,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_PREVIEW,
  CHAT_COMPANION_VIEW_REGISTRY,
  createDocumentCompanionView,
  createPreviewCompanionView,
  filterChatCompanionViewsForThread,
  isChatCompanionViewVisible,
  normalizeChatCompanion,
  openChatCompanionView,
  switchChatCompanionThread,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

const GIT = { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' }
const DOC = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/guide.md' })
const layout = (state) => state.views.map((view) => `${view.area}:${view.key}`)

test('each thread has its own preview view, which opens on top', () => {
  assert.deepEqual(createPreviewCompanionView({ threadId: 'thread 1' }), {
    key: 'preview:thread%201',
    type: CHAT_COMPANION_PREVIEW,
    threadId: 'thread 1',
    label: 'Preview',
  })
  assert.equal(createPreviewCompanionView({ threadId: ' ' }), null)
  assert.deepEqual(CHAT_COMPANION_VIEW_REGISTRY.get(CHAT_COMPANION_PREVIEW), { type: 'preview', singleton: false, opensOnTop: true, opensBelow: false })
  assert.equal(normalizeChatCompanion('preview:thread%201'), 'preview:thread%201')
})

test('the preview takes the top area and keeps the open view below it', () => {
  const withGit = openChatCompanionView({}, GIT)
  const state = openChatCompanionView(withGit, createPreviewCompanionView({ threadId: 't1' }))
  assert.deepEqual(layout(state), ['top:preview:t1', 'bottom:git'])
  assert.equal(state.activeKey, 'preview:t1')
  assert.deepEqual(state.areaKeys, { [CHAT_COMPANION_AREA_TOP]: 'preview:t1', [CHAT_COMPANION_AREA_BOTTOM]: 'git' })
  // A view opened while the preview shows on top goes below it.
  const withDoc = openChatCompanionView(state, DOC)
  assert.deepEqual(layout(withDoc), ['top:preview:t1', 'bottom:git', `bottom:${DOC.key}`])
})

test('switching threads keeps only the preview of the thread on screen', () => {
  const state = [GIT, DOC, createPreviewCompanionView({ threadId: 't1' })]
    .reduce((current, view) => openChatCompanionView(current, view), {})
  const other = filterChatCompanionViewsForThread(state, 't2')
  assert.deepEqual(layout(other).sort(), ['top:git', `top:${DOC.key}`].sort())
  const same = filterChatCompanionViewsForThread(state, 't1')
  assert.equal(same.views.length, 3)
})

test('switching threads preserves the other visible area without reopening a hidden panel', () => {
  const state = openChatCompanionView(openChatCompanionView({}, GIT), createPreviewCompanionView({ threadId: 't1' }))
  const other = filterChatCompanionViewsForThread(state, 't2')
  assert.equal(other.activeKey, GIT.key)
  assert.deepEqual(other.areaKeys, { top: GIT.key, bottom: '' })
  assert.equal(isChatCompanionViewVisible(other, GIT.key), true)

  const hidden = filterChatCompanionViewsForThread({ ...state, activeKey: '' }, 't2')
  assert.equal(hidden.activeKey, '', 'thread navigation must not reopen an already hidden panel')
})

test('a thread gets its browser back, where it was, when the user returns to it', () => {
  const preview = createPreviewCompanionView({ threadId: 't1' })
  const state = openChatCompanionView(openChatCompanionView({}, GIT), preview)
  const away = switchChatCompanionThread(state, { from: 't1', to: 't2' })
  assert.equal(isChatCompanionViewVisible(away.dock, preview.key), false)
  assert.equal(away.dock.activeKey, GIT.key)
  const back = switchChatCompanionThread(away.dock, { from: 't2', to: 't1', parked: away.parked })
  assert.deepEqual(layout(back.dock), layout(state))
  assert.equal(isChatCompanionViewVisible(back.dock, preview.key), true)
  assert.equal(back.dock.activeKey, state.activeKey)
  assert.equal(back.parked.t1, undefined)
  // A browser the user closed before leaving stays closed on return.
  const closed = switchChatCompanionThread({ ...state, activeKey: '' }, { from: 't1', to: 't2' })
  const reopened = switchChatCompanionThread(closed.dock, { from: 't2', to: 't1', parked: closed.parked })
  assert.equal(reopened.dock.activeKey, '')
  // Another thread's parked browser never shows in this one.
  const third = switchChatCompanionThread(away.dock, { from: 't2', to: 't3', parked: away.parked })
  assert.equal(third.dock.views.some((view) => view.key === preview.key), false)
  assert.ok(third.parked.t1)
})

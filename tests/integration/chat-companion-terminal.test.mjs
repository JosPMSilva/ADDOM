import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_TERMINAL,
  createDocumentCompanionView,
  createTerminalCompanionView,
  isChatCompanionTerminalShown,
  isChatCompanionViewVisible,
  normalizeChatCompanion,
  openChatCompanionView,
  parkChatCompanionView,
  switchChatCompanionThread,
  unparkChatCompanionView,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

const GIT = { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' }
const DOC = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/guide.md' })
const layout = (state) => state.views.map((view) => `${view.area}:${view.key}`)

test('each thread has one terminal view, keyed by the thread', () => {
  assert.deepEqual(createTerminalCompanionView({ threadId: 'thread 1' }), {
    key: 'terminal:thread%201',
    type: CHAT_COMPANION_TERMINAL,
    threadId: 'thread 1',
    label: 'Terminal',
  })
  assert.equal(createTerminalCompanionView({ threadId: ' ' }), null)
  assert.equal(normalizeChatCompanion('terminal:thread%201'), 'terminal:thread%201')
})

test('the terminal takes the whole panel alone and opens below a view already shown', () => {
  const alone = openChatCompanionView({}, createTerminalCompanionView({ threadId: 't1' }))
  assert.deepEqual(layout(alone), ['top:terminal:t1'])
  const besideDocument = openChatCompanionView(openChatCompanionView({}, DOC), createTerminalCompanionView({ threadId: 't1' }))
  assert.deepEqual(layout(besideDocument), [`top:${DOC.key}`, 'bottom:terminal:t1'])
  assert.equal(isChatCompanionViewVisible(besideDocument, DOC.key), true)
  assert.equal(isChatCompanionViewVisible(besideDocument, 'terminal:t1'), true)
})

test('a terminal stays with its thread across a switch and comes back shown', () => {
  const dock = openChatCompanionView({}, createTerminalCompanionView({ threadId: 't1' }))
  const away = switchChatCompanionThread(dock, { from: 't1', to: 't2' })
  assert.equal(away.dock.views.length, 0)
  const back = switchChatCompanionThread(away.dock, { from: 't2', to: 't1', parked: away.parked })
  assert.equal(isChatCompanionViewVisible(back.dock, 'terminal:t1'), true)
})

test('a shell opened in a thread that is not shown is waiting when that thread is shown', () => {
  const parked = parkChatCompanionView({}, createTerminalCompanionView({ threadId: 't2' }))
  assert.equal(parkChatCompanionView(parked, createTerminalCompanionView({ threadId: 't2' })), parked)
  const arrived = switchChatCompanionThread(openChatCompanionView({}, GIT), { from: 't1', to: 't2', parked })
  assert.equal(isChatCompanionViewVisible(arrived.dock, 'terminal:t2'), true)
  assert.deepEqual(unparkChatCompanionView(parked, 't2', 'terminal:t2'), {})
})

test('the terminal counts as shown only for the shown thread while its area shows it', () => {
  const dock = openChatCompanionView(openChatCompanionView({}, DOC), createTerminalCompanionView({ threadId: 't1' }))
  const appState = { activeThreadId: 't1', activeChatCompanion: dock.activeKey, chatCompanionAreaKeys: dock.areaKeys }
  assert.equal(isChatCompanionTerminalShown(appState, 't1'), true)
  assert.equal(isChatCompanionTerminalShown({ ...appState, activeThreadId: 't2' }, 't1'), false)
  assert.equal(isChatCompanionTerminalShown({ ...appState, activeChatCompanion: '' }, 't1'), false)
})

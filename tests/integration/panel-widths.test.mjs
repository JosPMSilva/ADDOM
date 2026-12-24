import test from 'node:test'
import assert from 'node:assert/strict'
import { PANEL_DRAG_HOLD, resolvePanelDragStage } from '../../src/renderer/components/chat/panel-widths.mjs'
import {
  DEFAULT_CHAT_COMPANION_WIDTH,
  MIN_CHAT_COMPANION_WIDTH,
  clampChatCompanionWidth,
  resolveChatCompanionMaximumWidth,
  resolveChatCompanionSplitMaximumWidth,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

test('one panel width for every tab: the bounds depend only on the window', () => {
  assert.equal(resolveChatCompanionMaximumWidth(1552), 1552)
  assert.equal(resolveChatCompanionSplitMaximumWidth(1260, 1552), 780)
  assert.equal(clampChatCompanionWidth(333, 1552), 333)
  assert.equal(clampChatCompanionWidth('x', 1552), DEFAULT_CHAT_COMPANION_WIDTH)
  assert.equal(clampChatCompanionWidth(100, 1552), MIN_CHAT_COMPANION_WIDTH)
})

test('a drag past the narrowest width holds, then hides on release at its narrowest', () => {
  const minimum = 380
  assert.deepEqual(resolvePanelDragStage(420, { minimum }), { stage: 'resize', width: 420 })
  assert.deepEqual(resolvePanelDragStage(minimum - 1, { minimum }), { stage: 'hold', width: minimum })
  assert.deepEqual(resolvePanelDragStage(minimum - PANEL_DRAG_HOLD, { minimum }), { stage: 'hold', width: minimum })
  assert.deepEqual(resolvePanelDragStage(minimum - PANEL_DRAG_HOLD - 1, { minimum }), { stage: 'hide', width: minimum })
  // Dragging back cancels: the stage follows the pointer, nothing is latched.
  assert.equal(resolvePanelDragStage(500, { minimum }).stage, 'resize')
})

test('without a hide action the drag only holds', () => {
  assert.deepEqual(resolvePanelDragStage(10, { minimum: 300, canHide: false }), { stage: 'hold', width: 300 })
})

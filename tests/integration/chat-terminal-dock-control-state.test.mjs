import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveTerminalDockControlState, resolveTerminalDockInput } from '../../src/renderer/components/chat/chat-terminal-dock-control-state.mjs'

const labels = {
  aiControlsShell: 'AI controls',
  userControlsShell: 'You control',
  typingBlockedUntilTakeover: 'Take over to type',
  aiWaitingForUser: 'AI is waiting',
  takeoverActiveNotice: 'Takeover active',
}

test('an AI-owned running shell offers takeover and explains who controls it', () => {
  const state = resolveTerminalDockControlState({
    selectedSession: { id: 's1', controlOwner: 'model', lifecycleState: 'running' },
    labels,
  })
  assert.equal(state.showTakeOverAction, true)
  assert.equal(state.showHandBackAction, false)
  assert.equal(state.canExplainControlState, true)
  assert.equal(state.controlDetailMessage, 'AI controls')
  assert.equal(state.resolvedActionNotice, null)
})

test('typing into an AI-owned shell asks for takeover first', () => {
  const state = resolveTerminalDockControlState({
    selectedSession: { id: 's1', controlOwner: 'model', lifecycleState: 'running' },
    pendingTakeoverSessionId: 's1',
    labels,
  })
  assert.equal(state.pendingTakeover, true)
  assert.equal(state.controlDetailMessage, 'Take over to type')
})

test('only a takeover from the AI is announced, not a shell the user opened', () => {
  const takenOver = resolveTerminalDockControlState({
    selectedSession: { id: 's1', controlOwner: 'user', takeoverState: 'user_takeover', lifecycleState: 'running' },
    labels,
  })
  assert.equal(takenOver.showHandBackAction, true)
  assert.deepEqual(takenOver.resolvedActionNotice, { tone: 'success', message: 'Takeover active' })

  const userOpened = resolveTerminalDockControlState({
    selectedSession: { id: 's2', controlOwner: 'user', openedBy: 'user', lifecycleState: 'running' },
    labels,
  })
  assert.equal(userOpened.sessionOpenedByUser, true)
  assert.equal(userOpened.resolvedActionNotice, null)
  assert.equal(userOpened.controlDetailMessage, 'You control')
})

test('ended or failed shells hide control actions; a store notice wins over the takeover notice', () => {
  for (const session of [
    { id: 's1', controlOwner: 'model', lifecycleState: 'exited' },
    { id: 's1', controlOwner: 'model', lifecycleState: 'running', failureReason: 'spawn_failed' },
    { id: 's1', controlOwner: 'model', lifecycleState: 'running', approvalState: 'denied' },
  ]) {
    const state = resolveTerminalDockControlState({ selectedSession: session, labels })
    assert.equal(state.showTakeOverAction, false)
    assert.equal(state.canExplainControlState, false)
  }
  const notice = { tone: 'info', message: 'Renamed' }
  const state = resolveTerminalDockControlState({
    selectedSession: { id: 's1', controlOwner: 'user', takeoverState: 'user_takeover' },
    actionNotice: notice,
    labels,
  })
  assert.equal(state.resolvedActionNotice, notice)
  assert.equal(resolveTerminalDockControlState({ labels }).canExplainControlState, false)
})

test('the terminal answers the shell while the AI controls it, but keys still ask for a takeover', () => {
  const modelSession = { id: 'term_model', controlOwner: 'model' }
  // After a resize the Windows ConPTY waits for the cursor position before it shows more output.
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[5;55R'), 'write')
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[?1;2c'), 'write')
  assert.equal(resolveTerminalDockInput(modelSession, 'dir\r'), 'takeover')
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[A'), 'takeover')
  assert.equal(resolveTerminalDockInput({ id: 'term_user', controlOwner: 'user' }, 'dir\r'), 'write')
  assert.equal(resolveTerminalDockInput(null, '\u001b[5;55R'), 'drop')
})

test('focus reports reach an AI-controlled shell without asking for a takeover', () => {
  const modelSession = { id: 'term_model', controlOwner: 'model' }
  // The ConPTY turns on focus reporting, so focusing or leaving the view sends ESC[I or ESC[O.
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[I'), 'write')
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[O'), 'write')
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[O\u001b[I'), 'write')
  // SS3 arrow keys and focus reports mixed with typing are still keys.
  assert.equal(resolveTerminalDockInput(modelSession, '\u001bOA'), 'takeover')
  assert.equal(resolveTerminalDockInput(modelSession, '\u001b[Ix'), 'takeover')
})

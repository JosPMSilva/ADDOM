import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildThreadProjectionPatch,
  snapshotProjectedThreadSession,
  createEmptyThreadSession,
} from '../../src/renderer/store/chat/thread-session-store-utils.mjs'

test("a fresh thread selects no terminal tab; whether its terminal shows is the side panel's state", () => {
  assert.deepEqual(createEmptyThreadSession().terminalDock, {
    selectedTabId: '',
    browserOpen: false,
    browserSection: 'current_thread',
    browserSelectionSessionId: '',
  })
})

test('buildThreadProjectionPatch keeps the selected terminal tab', () => {
  const patch = buildThreadProjectionPatch({
    terminalDock: {
      selectedTabId: 'term_1',
    },
  })

  assert.equal(patch.terminalDock.selectedTabId, 'term_1')
  assert.equal('collapsed' in patch.terminalDock, false)
})

test('projecting a thread again keeps an unchanged terminal dock and question request', () => {
  const session = {
    ...createEmptyThreadSession(),
    terminalDock: { selectedTabId: 'term_1', browserOpen: true, browserSection: 'history' },
    pendingQuestionUser: { header: 'Pick one', question: 'Which?', options: [{ label: 'A' }] },
  }
  const first = buildThreadProjectionPatch(session)
  const again = buildThreadProjectionPatch(session)
  const snapshot = snapshotProjectedThreadSession(first)
  assert.equal(again.terminalDock, first.terminalDock)
  assert.equal(again.pendingQuestionUser, first.pendingQuestionUser)
  assert.equal(snapshot.terminalDock, first.terminalDock)
  assert.equal(snapshot.pendingQuestionUser, first.pendingQuestionUser)
  assert.equal(first.terminalDock.browserSelectionSessionId, '')
  const changed = buildThreadProjectionPatch({ ...session, terminalDock: { ...session.terminalDock, selectedTabId: 'term_2' } })
  assert.notEqual(changed.terminalDock, first.terminalDock)
  assert.equal(changed.terminalDock.selectedTabId, 'term_2')
})

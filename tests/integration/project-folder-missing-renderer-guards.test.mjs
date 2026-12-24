import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const readSource = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('a project whose folder is gone starts no turn from the chat panel', () => {
  const panel = readSource('src/renderer/components/ChatPanel.jsx')
  assert.match(panel, /const folderMissing = useWorkspaceStore\(selectFolderMissing\)/)
  // Send, the home page's auto-send, Retry and Edit all wait on these.
  assert.match(panel, /const turnsBlocked = folderMissing \|\| timelineLoading/)
  assert.match(panel, /const canSend = !!activeThreadId\s+&& !turnsBlocked/)
  assert.match(panel, /const actionsDisabled = isStreaming \|\| turnsBlocked/)
  assert.match(panel, /request\.threadId !== activeThreadId \|\| isStreaming \|\| folderMissing/)
  assert.match(panel, /handleContinueInterruptedTurn: turnsBlocked \? null : handleContinueInterruptedTurn/)

  const actions = readSource('src/renderer/components/chat/use-chat-panel-composer-actions.mjs')
  assert.match(actions, /const sendMessage = useCallback\(\(rawContent, modeOverride, options = \{\}\) => \{\s+\/\/[^\n]*\n\s+if \(turnsBlocked\) return false/)
})

test('the home page marks a project whose folder is gone and only drafts the task there', () => {
  const home = readSource('src/renderer/components/ProjectEntryHomeSurface.jsx')
  assert.match(home, /autoSend: !viaFolder && !\(projectId && missingProjectIds\[projectId\]\)/)
  assert.match(home, /data-ui="project-entry-home-folder-missing"/)
  const entry = readSource('src/renderer/components/WorkspaceProjectEntry.jsx')
  assert.match(entry, /missingProjectIds=\{missingProjectIds\}/)
})

// Answering a question, choosing a plan direction, and Implement or Submit changes all lead to a
// turn; Implement and Submit change the stored plan first, so they wait for the folder too.
test('plan and question actions wait while the project folder is gone', () => {
  const composer = readSource('src/renderer/components/chat/ChatPanelComposerArea.jsx')
  // A thread still loading, or that failed to load, waits the same way.
  assert.match(composer, /const answersBlocked = folderMissing \|\| threadNotLoaded/)
  assert.match(composer, /resolveQuestionUserCardDisabled\(\{\s+disabled: disabled \|\| answersBlocked,/)
  assert.match(composer, /<PlanDirectionCard[\s\S]*?disabled=\{disabled \|\| isStreaming \|\| answersBlocked\}/)
  const view = readSource('src/renderer/components/chat/DocumentCompanionView.jsx')
  assert.equal((view.match(/planActionBusy \|\| folderMissing/g) || []).length, 3, 'submit, implement and the primary button')
  const panel = readSource('src/renderer/components/ChatPanel.jsx')
  assert.match(panel, /if \(folderMissing\) \{\s+clearPendingManagedPlanTurnRequest\(request\.id\)\s+return\s+\}/)
  // A thread still loading keeps the request, and the chat mode, until it has loaded.
  assert.match(panel, /if \(timelineLoading \|\| timelineLoadFailed\) return\s+let started = false/)
})

test('every surface that starts a turn waits on the same reasons', async () => {
  const gates = await import('../../src/renderer/store/workspace-turn-gates.mjs')
  const state = { activeProjectId: 'p', missingProjectIds: {}, activeThreadId: 't', loadingTimeline: false, failedTimelineThreadId: '' }
  assert.equal(gates.selectTurnsBlocked(state), false)
  assert.equal(gates.selectTurnsBlocked({ ...state, missingProjectIds: { p: true } }), true)
  assert.equal(gates.selectTurnsBlocked({ ...state, loadingTimeline: true }), true)
  assert.equal(gates.selectTurnsBlocked({ ...state, failedTimelineThreadId: 't' }), true)
  assert.equal(gates.selectTurnsBlocked({ ...state, failedTimelineThreadId: 'other' }), false)
  // The helper wake waits on all of them, so a missing folder or a failed load never holds it as blocked.
  assert.match(readSource('src/renderer/components/chat/use-background-helper-wake.mjs'), /queueBusy: queueBusy \|\| turnsBlocked/)
})

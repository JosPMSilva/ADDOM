import test from 'node:test'
import assert from 'node:assert/strict'
import { AGENT_STATUS_TONE } from '../../src/renderer/components/agents/agent-status-tone.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function readSource(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8')
}

test('completed agent markers expose one shared status hook across agent surfaces', () => {
  const navigatorSource = readSource('src/renderer/components/agents/AgentNavigatorRow.jsx')
  const conversationSource = readSource('src/renderer/components/agents/AgentConversationView.jsx')
  const streamSource = readSource('src/renderer/components/agents/AgentStreamReferenceGroup.jsx')

  assert.match(navigatorSource, /data-agent-status=\{row\.status\}/)
  assert.match(conversationSource, /data-agent-status=\{displayStatus\}/)
  assert.match(streamSource, /data-agent-status=\{reference\.status\}/)
})

test('a finished agent has a neutral dot, so a review with problems does not look passed', () => {
  assert.equal(AGENT_STATUS_TONE.completed, 'bg-text-tertiary')
  assert.equal(AGENT_STATUS_TONE.failed, 'bg-danger')
})

test('chat timeline owns the soft boundary and reserves the composer inset as bottom safety space', () => {
  const viewSource = readSource('src/renderer/components/chat/ChatPanelView.jsx')
  const composerSource = readSource('src/renderer/components/chat/ChatPanelComposerArea.jsx')
  const timelineSource = readSource('src/renderer/components/chat/ChatPanelTimelineArea.jsx')

  assert.match(composerSource, /className="shrink-0 px-4 pb-2 bg-transparent pointer-events-none"/)
  assert.match(timelineSource, /className="h-full overflow-y-auto \[overflow-anchor:none\] \[scrollbar-gutter:stable_both-edges\] px-1\.5 pt-4 pb-3 flex flex-col items-center gap-2"/)
  assert.doesNotMatch(viewSource, /data-ui="chat-composer-transcript-fade"/)
})

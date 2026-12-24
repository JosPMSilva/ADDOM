import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { runbookTucksBelow } from '../../src/renderer/components/chat/timeline-block-turn.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

function stoppedThenNextPrompt() {
  return mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId: 'stopped', createdAt: 1000, meta: { turnId: 'stopped' } },
    { eventId: 2, kind: 'user_message', turnId: 'stopped', createdAt: 1010, content: 'Run the command.' },
    { eventId: 3, kind: 'turn_cancelled', turnId: 'stopped', createdAt: 7000, meta: { turnId: 'stopped' } },
    { eventId: 4, kind: 'user_message', turnId: 'later', createdAt: 8000, content: 'Next request' },
  ])
}

test('a stopped turn keeps a turn\'s space before the next prompt and before the composer', () => {
  const blocks = buildTimelineBlocks(stoppedThenNextPrompt().timeline)
  const index = blocks.findIndex((block) => block.kind === 'runbook' && block.turnId === 'stopped')
  assert.ok(index >= 0)
  // Mid-chat: the next row is another turn's prompt.
  assert.equal(runbookTucksBelow({ turnId: 'stopped', nextBlock: blocks[index + 1] }), false)
  // Last row in the chat: only the composer follows.
  assert.equal(runbookTucksBelow({ turnId: 'stopped', nextBlock: null }), false)
})

test('a settled line tucks only its own turn\'s rows up close', () => {
  const ownAnswer = { kind: 'entry', entry: { kind: 'message', message: { role: 'assistant', streamMeta: { turnId: 'stopped' } } } }
  assert.equal(runbookTucksBelow({ turnId: 'stopped', nextBlock: ownAnswer }), true)
  assert.equal(runbookTucksBelow({ turnId: 'stopped', rendersRunbook: true }), true)
  assert.equal(runbookTucksBelow({ turnId: 'stopped', rendersFilesLink: true }), true)
  // A turn without an id cannot claim the next row.
  assert.equal(runbookTucksBelow({ turnId: '', nextBlock: { kind: 'runbook', turnId: '' } }), false)
})

test('the stopped line and its expanded card both keep a turn\'s bottom space when nothing of theirs follows', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const turn = stoppedThenNextPrompt().liveExecution.turnsById.stopped
  const rootClass = (html) => html.match(/data-live-execution-stream-root="true"[^>]*class="([^"]*)"/)?.[1]
    ?? html.match(/class="([^"]*)"[^>]*data-live-execution-stream-root="true"/)?.[1]
  const ending = rootClass(renderToStaticMarkup(React.createElement(Block, { turn, isLiveTurn: false, tuckBelow: false })))
  const tucked = rootClass(renderToStaticMarkup(React.createElement(Block, { turn, isLiveTurn: false, tuckBelow: true })))
  assert.match(ending, /(^|\s)mb-5(\s|$)/)
  assert.match(tucked, /(^|\s)-mb-1\.5(\s|$)/)
  assert.doesNotMatch(tucked, /(^|\s)mb-5(\s|$)/)
})

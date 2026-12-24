import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  UNDECIDED_TEXT_HOLD_MS,
  placeUndecidedText,
  streamShowsText,
} from '../../src/renderer/components/chat/undecided-answer-text.mjs'
import { createStreamRuntime } from '../../src/renderer/components/chat/chat-event-bridge-stream-runtime.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(() => closeViteSsrLoader())

const live = { isLiveTurn: true, isAssistant: true, hasText: true, text: 'Let me check the parser:' }

test('undecided text waits for the hold before it is drawn anywhere', () => {
  assert.equal(UNDECIDED_TEXT_HOLD_MS, 300)
  assert.deepEqual(placeUndecidedText({ ...live, visible: false }),
    { undecided: true, showBubble: false, pendingAnswerText: '' })
  assert.deepEqual(placeUndecidedText({ ...live, cardShown: true, visible: false }),
    { undecided: true, showBubble: false, pendingAnswerText: '' })
})

test('with no execution card drawn, undecided text is drawn as the answer after the hold', () => {
  assert.deepEqual(placeUndecidedText({ ...live, visible: true }),
    { undecided: true, showBubble: true, pendingAnswerText: '' })
})

test('while the card is drawn, undecided text streams as its last row, from the first step on', () => {
  assert.deepEqual(placeUndecidedText({ ...live, cardShown: true, visible: true }),
    { undecided: true, showBubble: false, pendingAnswerText: 'Let me check the parser:' })
})

test('a labelled final answer, a settled turn and a user message are drawn as they are', () => {
  for (const input of [
    { ...live, cardShown: true, visible: false, finalAnswerPhase: true },
    { ...live, cardShown: true, visible: false, isLiveTurn: false },
    { ...live, cardShown: true, visible: false, isAssistant: false },
  ]) {
    const placed = placeUndecidedText(input)
    assert.equal(placed.undecided, false)
    assert.equal(placed.showBubble, true)
    assert.equal(placed.pendingAnswerText, '')
  }
})

test('text the provider labels as the final answer marks the live message', () => {
  const appended = []
  const runtime = createStreamRuntime({
    useChatStore: {
      getState: () => ({
        appendChunk: (id, delta, options = {}) => appended.push({ id, delta, streamMeta: options.streamMeta }),
        appendReasoning() {}, setStreamMeta() {}, markStreamStarted() {}, finalizeStreamMeta() {},
      }),
    },
  })
  runtime.queueBufferedChannelChunk('plain', 'text', 'Unlabelled.', { threadId: 't' })
  runtime.queueBufferedChannelChunk('labelled', 'text', 'The answer.', { threadId: 't', phase: 'final_answer' })
  runtime.flushBufferedAllForMessage('plain')
  runtime.flushBufferedAllForMessage('labelled')
  assert.equal(appended.find((call) => call.id === 'plain')?.streamMeta?.finalAnswerPhase, undefined)
  assert.equal(appended.find((call) => call.id === 'labelled')?.streamMeta?.finalAnswerPhase, true)
  runtime.clearBuffers()
})

function liveTurn() {
  return {
    turnId: 'turn-pending', status: 'active',
    eventOrder: ['tool'],
    eventsById: { tool: { id: 'tool', kind: 'tool_result', status: 'ok', activity: { toolName: 'read_file', label: 'Read parser.ts' } } },
  }
}

test('a live card draws undecided text as its last row; a settled card does not', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const html = renderToStaticMarkup(React.createElement(Block, {
    turn: liveTurn(), isLiveTurn: true, pendingAnswerText: 'Let me check the parser:',
  }))
  assert.match(html, /data-ui="execution-pending-answer"[\s\S]*Let me check the parser:/)
  assert.equal(html.match(/data-ui="execution-pending-answer"/g)?.length, 1)

  const settled = renderToStaticMarkup(React.createElement(Block, {
    turn: { ...liveTurn(), status: 'done' }, isLiveTurn: false, pendingAnswerText: 'Let me check the parser:',
  }))
  assert.doesNotMatch(settled, /execution-pending-answer/)
})

test('the card keeps pending text until one of its commentary rows holds it', () => {
  const text = 'Now writing  placement-probe.md\nwith 40 fruits.'
  assert.equal(streamShowsText([], text), false)
  assert.equal(streamShowsText([{ kind: 'tool', label: text }], text), false)
  assert.equal(streamShowsText([{ kind: 'commentary', label: 'Reading package.json.' }], text), false)
  // Merged with the commentary before it, and with its spacing normalized.
  assert.equal(streamShowsText([{ kind: 'commentary', label: 'Reading package.json. Now writing placement-probe.md with 40 fruits.' }], text), true)
  assert.equal(streamShowsText([{ kind: 'cluster', items: [{ kind: 'commentary', label: text }] }], text), true)
  assert.equal(streamShowsText([{ kind: 'commentary', label: text }], ''), false)
  // Commentary rows are passed through normalizeReasoningPreview; streamShowsText matches that normalized text too.
  assert.equal(
    streamShowsText([{ kind: 'commentary', label: 'Checking config. Next step' }], 'Checking config.\n---\nNext step'),
    true,
  )
})

test('LiveExecutionStreamBlock clears lingering pending text immediately once answerBubbleShown is true', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const blockSource = fs.readFileSync(path.resolve('src/renderer/components/chat/LiveExecutionStreamBlock.jsx'), 'utf8')
  const shellSource = fs.readFileSync(path.resolve('src/renderer/components/chat/TurnShell.jsx'), 'utf8')
  assert.match(blockSource, /!isLiveTurn \|\| answerBubbleShown \|\| streamShowsText\(streamItems, lastPendingRef\.current\)/)
  assert.match(shellSource, /answerBubbleShown=\{hasAnswer\}/)
})

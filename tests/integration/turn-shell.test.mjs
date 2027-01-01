import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { shouldRenderExecutionTurn } from '../../src/renderer/components/chat/turn-shell-execution.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
after(closeViteSsrLoader)

test('compaction-only turns show their result outside collapsed execution after reload', async () => {
  const { default: TurnShell } = await ssrLoadRendererModule('/components/chat/TurnShell.jsx')
  {
    const kind = 'context_compacted'
    const meta = { summarizedSteps: 12, estimatedBeforeTokens: 4000, estimatedAfterTokens: 1200, status: 'applied' }
    const mapped = mapTimelineFromPersistedEvents([
      { eventId: 1, threadId: 'thread', turnId: 'compact', kind: 'turn_started', createdAt: 1, meta: { turnId: 'compact' } },
      { eventId: 2, threadId: 'thread', turnId: 'compact', kind, createdAt: 2, meta },
      { eventId: 3, threadId: 'thread', turnId: 'compact', kind: 'turn_completed', createdAt: 3, meta: { status: 'completed' } },
    ])
    const html = renderToStaticMarkup(React.createElement(TurnShell, {
      turnId: 'compact', activities: mapped.toolActivity, executionTurn: mapped.liveExecution.turnsById.compact,
    }))
    const notice = html.match(/<div data-ui="compaction-notice"[\s\S]*$/)?.[0]
    assert.ok(notice, 'compaction notice must be present')
    assert.doesNotMatch(html, /data-live-execution-stream-root|live-execution-turn-panel-compact/,
      'a compaction-only turn is the notice row, not an expandable turn card')
    assert.match(notice, /Context compacted/)
    assert.match(notice, /aria-expanded="false"/, 'the counts and summary open from the row')
  }
})

test('a skipped compaction shows the retained-history reason without a success label', async () => {
  const { default: TurnShell } = await ssrLoadRendererModule('/components/chat/TurnShell.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, threadId: 'thread', turnId: 'compact', kind: 'turn_started', createdAt: 1, meta: { turnId: 'compact' } },
    { eventId: 2, threadId: 'thread', turnId: 'compact', kind: 'context_compacted', createdAt: 2,
      meta: { status: 'skipped', skipReason: 'no_reduction' } },
    { eventId: 3, threadId: 'thread', turnId: 'compact', kind: 'turn_completed', createdAt: 3, meta: { status: 'completed' } },
  ])
  const html = renderToStaticMarkup(React.createElement(TurnShell, {
    turnId: 'compact', activities: mapped.toolActivity, executionTurn: mapped.liveExecution.turnsById.compact,
  }))
  assert.match(html, /data-compaction-kind="skipped"/)
  assert.match(html, /The existing history was kept/)
  assert.doesNotMatch(html, /Context compacted/)
})

test('shouldRenderExecutionTurn keeps identified turns and ignores empty placeholders', () => {
  assert.equal(shouldRenderExecutionTurn(null), false)
  assert.equal(shouldRenderExecutionTurn({ status: 'done', eventOrder: [] }), false)
  assert.equal(shouldRenderExecutionTurn({ turnId: 'turn', status: 'done', eventOrder: [] }), true)
  assert.equal(shouldRenderExecutionTurn({ status: 'done', eventOrder: ['a'] }), true)
  assert.equal(shouldRenderExecutionTurn({ status: 'done', itemOrder: ['a'] }), true)
  assert.equal(shouldRenderExecutionTurn({ status: 'active', eventOrder: [] }, { isLiveTurn: true }), true)
  assert.equal(
    shouldRenderExecutionTurn({ status: 'interrupted', eventOrder: [] }, { canContinueInterrupted: true }),
    true,
  )
  assert.equal(
    shouldRenderExecutionTurn({ status: 'interrupted', eventOrder: [] }, { canContinueInterrupted: false }),
    false,
  )
})

test('TurnShell renders inline execution → answer → changed-files footer without a collapsible Completed header', async () => {
  const mod = await ssrLoadRendererModule('/components/chat/TurnShell.jsx')
  const TurnShell = mod?.default
  assert.ok(TurnShell)

  const withEmptyExecution = renderToStaticMarkup(React.createElement(TurnShell, {
    turnId: 't1',
    executionTurn: { turnId: 't1', status: 'done', eventOrder: [], eventsById: {} },
    fileRows: [{ fileChange: { filePath: 'a.js', addedLines: 1, removedLines: 0 } }],
  }, React.createElement('p', null, 'Answer text')))

  assert.match(withEmptyExecution, /data-turn-shell="true"/)
  assert.doesNotMatch(withEmptyExecution, />Completed</)
  assert.doesNotMatch(withEmptyExecution, /<button[^>]*data-turn-header-dock-row="execution"/)
  assert.match(withEmptyExecution, /data-turn-shell-slot="answer"/)
  assert.match(withEmptyExecution, /data-ui="turn-shell-files-link"/)
  assert.ok(
    withEmptyExecution.indexOf('data-turn-shell-slot="answer"')
      < withEmptyExecution.indexOf('data-ui="turn-shell-files-link"'),
  )

  // No execution at all: the count stands on its own line below the answer.
  const answerOnly = renderToStaticMarkup(React.createElement(TurnShell, {
    turnId: 't0',
    fileRows: [{ fileChange: { filePath: 'a.js', addedLines: 1, removedLines: 0 } }],
  }, React.createElement('p', null, 'Answer text')))
  assert.match(answerOnly, /data-ui="turn-shell-files-link"/)
  assert.ok(
    answerOnly.indexOf('data-turn-shell-slot="answer"')
      < answerOnly.indexOf('data-ui="turn-shell-files-link"'),
  )

  const withExecution = renderToStaticMarkup(React.createElement(TurnShell, {
    turnId: 't2',
    executionTurn: {
      turnId: 't2',
      status: 'done',
      itemOrder: ['reasoning:r1'],
      reasoningById: {
        r1: { id: 'r1', role: 'reasoning', status: 'done', detail: 'Thinking about it.' },
      },
      eventOrder: ['e1'],
      eventsById: {
        e1: { id: 'e1', kind: 'reasoning', status: 'done', detail: 'Thinking about it.' },
      },
    },
    fileRows: [{ fileChange: { filePath: 'b.js', addedLines: 2, removedLines: 0 } }],
  }, React.createElement('p', null, 'Final answer')))

  assert.match(withExecution, /data-turn-shell-slot="execution"/)
  assert.match(withExecution, /data-ui="settled-work-toggle"[^>]*aria-expanded="false"/)
  // Without start and end times there is no duration to give, so the line says only that it finished.
  assert.match(withExecution, />Completed</)
  assert.doesNotMatch(withExecution, /Worked for/)
  assert.match(withExecution, /data-turn-shell-slot="answer"/)
  assert.match(withExecution, /data-ui="turn-shell-files-link"/)
  assert.match(withExecution, /1 file/)
  assert.ok(
    withExecution.indexOf('data-turn-shell-slot="execution"')
      < withExecution.indexOf('data-turn-shell-slot="answer"'),
  )
  assert.ok(
    withExecution.indexOf('data-turn-shell-slot="answer"')
      < withExecution.indexOf('data-ui="turn-shell-files-link"'),
  )
})

test('unified stream and answer share one flush alignment without turn-shell indent', async () => {
  const { default: TurnShell } = await ssrLoadRendererModule('/components/chat/TurnShell.jsx')
  const { readFile } = await import('node:fs/promises')
  const executionTurn = {
    turnId: 't3', status: 'done', eventOrder: ['e1'],
    eventsById: { e1: { id: 'e1', kind: 'reasoning', status: 'done', detail: 'Thinking about it.' } },
  }
  const fileRows = [{ fileChange: { filePath: 'c.js', addedLines: 1, removedLines: 0 } }]
  const answer = React.createElement('p', null, 'Answer')
  const rendered = renderToStaticMarkup(React.createElement(TurnShell, { turnId: 't3', executionTurn, fileRows }, answer))
  assert.doesNotMatch(rendered, /data-turn-shell-indent/)
  const css = await readFile('src/renderer/styles/chat-turn-shell.css', 'utf8')
  assert.match(css, /\[data-ui='canonical-execution-stream'\] > \[data-ui='execution-commentary'\]/)
  assert.match(css, /\[data-retry-visible='true'\][^{]*\{\s*opacity: 1;/)
})

test('turn and step entry animations release their end frame, so a step tooltip paints above the next step', async () => {
  const { readFile } = await import('node:fs/promises')
  const css = await readFile('src/renderer/styles/chat-turn-shell.css', 'utf8')
  const entries = [...css.matchAll(/animation:\s*addom-(?:turn-enter|row-enter|fade-in)\b[^;]*;/g)].map((match) => match[0])
  assert.equal(entries.length, 3)
  for (const entry of entries) assert.match(entry, /\sbackwards;$/, entry)
})

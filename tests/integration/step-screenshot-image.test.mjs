import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { applyHydratedToolResultActivity } from '../../src/renderer/store/chat/timeline-hydration-tool-result.mjs'
import { mapActivityToCanonicalExecutionEvents } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { reduceCanonicalExecutionEvent } from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

const RESULT = 'Screenshot captured: 1280x800 (image/jpeg). Your copy is 1024x640.'

function rowFor(activity) {
  const state = mapActivityToCanonicalExecutionEvents(activity)
    .reduce(reduceCanonicalExecutionEvent, { turnsById: {}, turnOrder: [] })
  return buildExecutionStreamItems(state.turnsById.turn, { tools: true }).find((item) => item.kind === 'tool')
}

const BASE = {
  id: 'shot', type: 'result', eventKind: 'tool_result', threadId: 'thread', turnId: 'turn', stepId: 'step',
  toolName: 'browser_action', decision: 'approved', startedAt: 1, finishedAt: 2,
}

test('a screenshot step shows only its picture, live and in a reopened chat', () => {
  const live = rowFor({ ...BASE, toolInput: { action: 'screenshot' }, result: RESULT, capturedImageId: 'att_1' })
  assert.equal(live.imageId, 'att_1')
  assert.deepEqual(live.evidenceSections, [])
  assert.equal(live.expandable, false)

  const reopened = { ...BASE }
  applyHydratedToolResultActivity(reopened, {
    toolName: 'browser_action', toolInput: { action: 'screenshot' }, capturedImageId: 'att_1',
  }, RESULT)
  assert.equal(rowFor(reopened).imageId, 'att_1')
})

test('a screenshot that failed keeps its text', () => {
  const row = rowFor({ ...BASE, isError: true, toolInput: { action: 'screenshot' }, result: 'Screenshot failed: no page is open.' })
  assert.equal(row.imageId, undefined)
  assert.equal(row.expandable, true)
})

test('the row draws the stored picture as a thumbnail that opens larger', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  const html = renderToStaticMarkup(React.createElement(Row, {
    item: { id: 'shot', toolKind: 'browser', label: 'Took screenshot', verb: 'Took screenshot', imageId: 'att_1' },
  }))
  assert.match(html, /<button[^>]*aria-label="Took screenshot"[^>]*aria-haspopup="dialog"/)
  assert.match(html, /<img[^>]*src="addom-attachment:\/\/attachment\/att_1"/)
  assert.doesNotMatch(html, /execution-evidence-toggle|<pre/)
})

test('a form filled in only in part says so and keeps its details beside the picture', async () => {
  const result = 'Target tab 1.\nFilled in 1 of 3 fields, read back from the PDF:\n#2 "City" was not filled in: it did not take the click.'
  const step = { ...BASE, toolInput: { action: 'fill_form' }, capturedImageId: 'att_1' }
  const row = rowFor({ ...step, result })
  assert.deepEqual([row.label, row.imageId, row.expandable], ['Filled in 1 of 3 fields', 'att_1', true])
  const { default: Row } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  const html = renderToStaticMarkup(React.createElement(Row, { item: row }))
  assert.match(html, /execution-evidence-toggle[^]*addom-attachment:/)
  const whole = rowFor({ ...step, result: 'Filled in 3 of 3 fields.' })
  assert.deepEqual([whole.label, whole.expandable], ['Filled in the form', false])
})

test('a form that changed by itself keeps its details beside the picture', () => {
  const step = { ...BASE, toolInput: { action: 'fill_form' }, capturedImageId: 'att_1' }
  for (const note of ['Also changed, though not asked for: #2 "No.": "42". Check that they are right.', 'The form now has 4 boxes instead of 5, so their numbers can have moved: inspect it again.']) {
    const row = rowFor({ ...step, result: `Filled in 1 of 1 fields, read back from the PDF:\n#1 "Name": "Ana"\n${note}` })
    assert.deepEqual([row.label, row.imageId, row.expandable], ['Filled in the form', 'att_1', true])
  }
})

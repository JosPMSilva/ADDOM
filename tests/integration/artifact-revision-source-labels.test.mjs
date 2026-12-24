import test from 'node:test'
import assert from 'node:assert/strict'
import { revisionProvenanceLabel, sourceLabel } from '../../src/renderer/components/artifacts/artifact-panel-labels.mjs'
const t = (_key, options) => options.defaultValue

test('manual editor revisions and unknown sources do not claim AI authorship', () => {
  assert.equal(sourceLabel(t, 'manual_edit'), 'You (editor)')
  assert.equal(sourceLabel(t, 'merge_resolution'), 'Change')
  assert.equal(sourceLabel(t, ''), 'Change')
  assert.equal(sourceLabel(t, 'ai_write'), 'AI write')
  assert.equal(sourceLabel(t, 'ai_suggestion'), 'suggestion')
})

test('revision provenance quotes the chat title so it reads apart from the label', () => {
  const interpolate = (_key, options) => options.defaultValue.replace(/\{\{(\w+)\}\}/g, (_m, name) => options[name])
  assert.equal(revisionProvenanceLabel(interpolate, { origin_thread_title: 'Fix the README' }, 'en'), 'Thread “Fix the README”')
})

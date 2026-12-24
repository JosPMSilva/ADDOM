import test from 'node:test'
import assert from 'node:assert/strict'

import { assignDockTabNumbers, buildDisambiguatedTabLabel } from '../../src/renderer/components/chat/chat-terminal-dock-utils.mjs'

const tab = (id, baseLabel = 'cmd') => ({ key: `session:${id}`, baseLabel, kind: 'session', session: { id } })

// Renders the dock's tab labels the way it does on each render, carrying the numbers over.
function renderLabels(previousNumbers, tabs) {
  const numbers = assignDockTabNumbers(previousNumbers, tabs)
  const count = new Map()
  for (const entry of tabs) count.set(entry.baseLabel, (count.get(entry.baseLabel) || 0) + 1)
  const seen = new Map()
  const labels = tabs.map((entry) => {
    const index = seen.get(entry.baseLabel) || 0
    seen.set(entry.baseLabel, index + 1)
    return buildDisambiguatedTabLabel(entry.baseLabel, { ...entry, tabNumber: numbers.get(entry.key)?.number }, index, count.get(entry.baseLabel))
  })
  return { numbers, labels }
}

test('opening another shell keeps the first one as tab 1', () => {
  let state = renderLabels(new Map(), [tab('a')])
  assert.deepEqual(state.labels, ['cmd'])
  state = renderLabels(state.numbers, [tab('a'), tab('b')])
  assert.deepEqual(state.labels, ['cmd 1', 'cmd 2'])
  state = renderLabels(state.numbers, [tab('a'), tab('b'), tab('c')])
  assert.deepEqual(state.labels, ['cmd 1', 'cmd 2', 'cmd 3'])
})

test('closing a shell does not renumber the ones still open', () => {
  let state = renderLabels(new Map(), [tab('a'), tab('b'), tab('c')])
  state = renderLabels(state.numbers, [tab('b'), tab('c')])
  assert.deepEqual(state.labels, ['cmd 2', 'cmd 3'])
  state = renderLabels(state.numbers, [tab('b'), tab('c'), tab('d')])
  assert.deepEqual(state.labels, ['cmd 2', 'cmd 3', 'cmd 4'])
})

test('shells with different labels number on their own', () => {
  const state = renderLabels(new Map(), [tab('a'), tab('p', 'pwsh'), tab('b'), tab('q', 'pwsh')])
  assert.deepEqual(state.labels, ['cmd 1', 'pwsh 1', 'cmd 2', 'pwsh 2'])
})

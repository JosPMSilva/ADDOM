import test from 'node:test'
import assert from 'node:assert/strict'
import { workspaceRailAutoCollapseStep as step } from '../../src/renderer/components/workspace/use-workspace-rail-hooks.mjs'

const run = (events) => {
  let previous = { enabled: false, narrow: false }
  let docked = null
  let open = events[0].open
  const requests = []
  for (const event of events) {
    if (typeof event.userOpen === 'boolean') open = event.userOpen
    const next = step({ enabled: event.enabled ?? true, narrow: event.narrow, open, previous, dockedOpenBeforeNarrow: docked })
    docked = next.dockedOpenBeforeNarrow
    previous = { enabled: event.enabled ?? true, narrow: event.narrow }
    if (next.requestOpen !== null) { requests.push(next.requestOpen); open = next.requestOpen }
  }
  return { requests, open }
}

test('widening after an automatic collapse reopens the docked rail', () => {
  assert.deepEqual(run([{ narrow: false, open: true }, { narrow: true }, { narrow: false }]), { requests: [false, true], open: true })
})

test('a rail the user had closed stays closed after narrowing and widening', () => {
  assert.deepEqual(run([{ narrow: false, open: false }, { narrow: true }, { narrow: false }]), { requests: [false], open: false })
})

test('using the narrow overlay does not change what widening restores', () => {
  // Opened as an overlay, then closed by picking a thread.
  assert.equal(run([{ narrow: false, open: true }, { narrow: true }, { narrow: true, userOpen: true }, { narrow: true, userOpen: false }, { narrow: false }]).open, true)
  // Still open as an overlay when widening: stays open, no extra request.
  assert.deepEqual(run([{ narrow: false, open: false }, { narrow: true }, { narrow: true, userOpen: true }, { narrow: false }]), { requests: [false], open: true })
})

test('leaving and re-entering Chat while narrow keeps the remembered docked state', () => {
  const result = run([
    { narrow: false, open: true },
    { narrow: true },
    { narrow: true, enabled: false },
    { narrow: true, enabled: true },
    { narrow: false, enabled: false },
  ])
  assert.equal(result.open, true)
})

test('re-entering Chat does not replace a user-closed docked state with an open overlay', () => {
  assert.deepEqual(run([
    { narrow: false, open: false },
    { narrow: true },
    { narrow: true, userOpen: true },
    { narrow: true, enabled: false },
    { narrow: true, enabled: true },
    { narrow: false },
  ]), { requests: [false, false], open: false })
})


test('starting narrow captures the saved docked preference once Chat becomes active', () => {
  for (const open of [true, false]) {
    assert.equal(run([
      { narrow: true, open, enabled: false },
      { narrow: true },
      { narrow: false },
    ]).open, open)
  }
})

test('each narrow round trip captures the latest deliberate docked preference', () => {
  assert.deepEqual(run([
    { narrow: false, open: true },
    { narrow: true },
    { narrow: false },
    { narrow: false, userOpen: false },
    { narrow: true },
    { narrow: false },
  ]), { requests: [false, true, false], open: false })
})

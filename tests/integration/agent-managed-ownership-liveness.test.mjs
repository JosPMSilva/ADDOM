import test from 'node:test'
import assert from 'node:assert/strict'

import { createManagedOwnership } from '../../src/main/agents/agent-managed-ownership.mjs'

function graphWith({ runStatus = 'running', nodeStatus = 'running', attemptStatus = 'running' } = {}) {
  return {
    run: { status: runStatus },
    nodes: [
      { id: 'a', parentNodeId: null, branchPath: ['a'], roleLabel: 'lead', status: nodeStatus },
      { id: 'b', parentNodeId: 'a', branchPath: ['a', 'b'], roleLabel: 'worker', status: 'running' },
    ],
    attempts: [{ id: 'att_a', nodeId: 'a', status: attemptStatus }],
  }
}

function ownership(graph) {
  return createManagedOwnership({ repository: { getRunGraph: () => graph } })
}

const owner = (extra = {}) => ({ runId: 'r', nodeId: 'a', attemptId: 'att_a', ...extra })

test('a running owner may message and address its own agents', () => {
  const o = ownership(graphWith())
  assert.equal(o.requireOwnedTarget(owner(), 'b').target.id, 'b')
  assert.equal(o.resolveMessageTarget(owner(), 'b').target.id, 'b')
})

test('a cancelled or finished owner cannot message, interrupt or follow up its agents', () => {
  for (const state of [{ attemptStatus: 'cancelled' }, { nodeStatus: 'completed' }, { runStatus: 'cancelled' }]) {
    const o = ownership(graphWith(state))
    assert.throws(() => o.requireOwnedTarget(owner(), 'b'), /owner_ended/)
    assert.throws(() => o.resolveMessageTarget(owner(), 'b'), /owner_ended/)
  }
})

test('an owner whose abort signal fired is refused even before its status is persisted', () => {
  const controller = new AbortController()
  controller.abort('stop')
  assert.throws(() => ownership(graphWith()).requireOwnedTarget(owner({ abortSignal: controller.signal }), 'b'), /owner_ended/)
})

test('plain owner lookup stays available for read-only use', () => {
  assert.equal(ownership(graphWith({ attemptStatus: 'cancelled' })).requireOwner(owner()).node.id, 'a')
})

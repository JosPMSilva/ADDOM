import test from 'node:test'
import assert from 'node:assert/strict'

import { createManagedOwnership } from '../../src/main/agents/agent-managed-ownership.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'

function node(id, roleLabel, parentNodeId, branchPath) {
  return { id, roleLabel, parentNodeId, branchPath, status: 'running' }
}

// root -> retailers (EU-retailer) -> scout_a, scout_b (both "Marketplace scout"), autodoc
// root -> other (Marketplace)
const graph = {
  nodes: [
    node('root', 'Coordinator', null, ['root']),
    node('agent_eu', 'EU-retailer', 'root', ['root', 'agent_eu']),
    node('agent_scout_a', 'Marketplace scout', 'agent_eu', ['root', 'agent_eu', 'agent_scout_a']),
    node('agent_scout_b', 'Marketplace scout', 'agent_eu', ['root', 'agent_eu', 'agent_scout_b']),
    node('agent_autodoc', 'autodoc', 'agent_eu', ['root', 'agent_eu', 'agent_autodoc']),
    node('agent_other', 'Marketplace', 'root', ['root', 'agent_other']),
  ],
  attempts: ['agent_eu', 'agent_autodoc', 'agent_other'].map((nodeId) => ({ id: `attempt_${nodeId}`, nodeId })),
}
const { requireOwnedTarget, resolveMessageTarget } = createManagedOwnership({ repository: { getRunGraph: () => graph } })
const owner = (nodeId) => ({ runId: 'run_01', nodeId, attemptId: `attempt_${nodeId}` })

test('a stable ID always resolves, and an exact unique owned name resolves to its ID', () => {
  assert.equal(requireOwnedTarget(owner('agent_eu'), 'agent_autodoc').target.id, 'agent_autodoc')
  assert.equal(requireOwnedTarget(owner('agent_eu'), 'autodoc').target.id, 'agent_autodoc')
})

test('a shared name is refused with the IDs that carry it, never a guess', () => {
  assert.throws(() => requireOwnedTarget(owner('agent_eu'), 'Marketplace scout'), (error) => {
    assert.match(error.message, /More than one agent is named "Marketplace scout"/)
    assert.match(error.message, /agent_scout_a \(Marketplace scout, running\); agent_scout_b/)
    assert.doesNotMatch(error.message, /agent_autodoc/)
    return true
  })
})

test('names match exactly and only among agents the caller may address', () => {
  // Not owned by agent_eu: the sibling named Marketplace.
  assert.throws(() => requireOwnedTarget(owner('agent_eu'), 'Marketplace'), /Agent node Marketplace was not found\. Use its agent_id\. You are agent_eu\. Your parent is root\. Agents you can address: agent_scout_a/)
  assert.throws(() => requireOwnedTarget(owner('agent_eu'), 'AUTODOC'), /was not found/)
  // An ID outside the caller's subtree keeps the ownership refusal.
  assert.throws(() => requireOwnedTarget(owner('agent_eu'), 'agent_other'), /is not owned by agent_eu/)
})

test('a helper can message its parent by its exact name or ID, and no agent outside its parent and descendants', () => {
  assert.equal(resolveMessageTarget(owner('agent_autodoc'), 'EU-retailer').target.id, 'agent_eu')
  assert.equal(resolveMessageTarget(owner('agent_autodoc'), 'agent_eu').target.id, 'agent_eu')
  assert.throws(() => resolveMessageTarget(owner('agent_autodoc'), 'Marketplace'), /You are agent_autodoc\. Your parent is agent_eu\. Agents you can address: agent_eu \(EU-retailer, running\)\./)
  for (const outside of ['agent_other', 'agent_scout_a', 'root']) {
    assert.throws(() => resolveMessageTarget(owner('agent_autodoc'), outside),
      new RegExp(`Agent ${outside} is not your parent or one of your own agents, so you cannot message it\\. Use its agent_id\\. You are agent_autodoc`))
  }
  assert.equal(resolveMessageTarget(owner('agent_eu'), 'agent_scout_b').target.id, 'agent_scout_b')
  assert.equal(resolveMessageTarget(owner('agent_eu'), 'root').target.id, 'root')
  assert.throws(() => resolveMessageTarget(owner('agent_eu'), 'Marketplace scout'), /More than one agent is named "Marketplace scout"/)
  // A name that equals an outside agent's ID is that agent, not a name lookup.
  assert.throws(() => requireOwnedTarget(owner('agent_eu'), 'root'), /Agent node root is not owned by agent_eu/)
})

test('a helper with collaboration tools is told its own and its parent agent_id without mutating system message 0', () => {
  const build = (toolNames, agentIdentity) => buildAgentMessages({ instruction: 'Check.' }, { name: 'autodoc' }, { toolNames, agentIdentity })
  const msgs = build(['send_message'], { nodeId: 'agent_autodoc', parentNodeId: 'agent_eu' })
  const msgsTurn2 = build(['send_message'], { nodeId: 'agent_autodoc_turn2', parentNodeId: 'agent_eu_turn2' })
  assert.equal(msgs[0].content, msgsTurn2[0].content, 'system prompt stays byte-stable across continuation turns')
  assert.match(msgs[1].content,
    /Your agent_id is agent_autodoc and your parent's is agent_eu\. Collaboration tools take agent_id values/)
  assert.doesNotMatch(build(['fetch_page'], { nodeId: 'agent_autodoc', parentNodeId: 'agent_eu' }).map(m => m.content).join('\n'), /Your agent_id/)
})

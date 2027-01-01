import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { delegationNoticeFacts, selectDelegationNotice } from '../../src/renderer/components/agents/agent-delegation-notice.mjs'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'

function policy(overrides = {}) {
  return {
    type: 'delegation_policy_v1',
    requestedCount: 3,
    effectiveStep: 'plus_4',
    extraAgentLimit: 4,
    branches: [
      { taskId: 'a', copies: 2, requestedEffort: 'high', effectiveEffort: 'medium', effortCeiling: 'medium' },
      { taskId: 'b', copies: 1, requestedEffort: 'low', effectiveEffort: 'high', effortCeiling: 'low' },
    ],
    ...overrides,
  }
}

test('the notice facts come from the grant and the admitted helpers only', () => {
  assert.equal(delegationNoticeFacts({ policy: null }), null)
  assert.equal(delegationNoticeFacts({ policy: { type: 'delegation_policy_v1' } }), null)
  assert.deepEqual(delegationNoticeFacts({ policy: policy(), consumedExtraAgents: 1 }), {
    extraLimit: 4, extraUsed: 1, effortLowered: 2, limitReached: false, limited: true,
  })
  const defaults = delegationNoticeFacts({ policy: policy({ branches: [
    { taskId: 'a', copies: 2, requestedEffort: 'provider_default', effortCeiling: 'low' }] }) })
  assert.equal(defaults.effortLowered, 0, 'a provider-default request is never described as lowered')
  assert.equal(defaults.limited, false)
})

test('the main chat speaks up only when a setting held the agents back, with a quiet way to change it', async () => {
  const { default: Notice } = await ssrLoadRendererModule('/components/agents/AgentDelegationNotice.jsx')
  const render = (props) => renderToStaticMarkup(React.createElement(Notice, props))
  const plain = [{ taskId: 'a', copies: 1 }]
  assert.equal(render({ policy: null }), '')
  assert.equal(render({ policy: policy({ branches: plain }), consumedExtraAgents: 2, onChange: () => {} }), '')

  const html = render({ policy: policy(), onChange: () => {} })
  assert.match(html, /role="status"/)
  assert.match(html, />Effort lowered for 2 agents</)
  assert.match(html, /data-ui="agent-delegation-notice-change"[^>]*title="Opens agent settings. Changes apply to your next request."[^>]*>Change</)

  const reached = render({ policy: policy({ branches: plain }), consumedExtraAgents: 4 })
  assert.match(reached, />Subagents: 4 of 4 used</)
  assert.doesNotMatch(reached, /Effort|Change/, 'no effort or link parts without facts or a handler')
})

test('a continued conversation renders the authority owner grant and helper count after a raise', async () => {
  const { default: Notice } = await ssrLoadRendererModule('/components/agents/AgentDelegationNotice.jsx')
  const ownerPolicy = policy({ effectiveStep: 'plus_2', extraAgentLimit: 2 })
  const runs = {
    owner: { id: 'owner', status: 'completed', delegationPolicy: ownerPolicy, consumedExtraAgents: 2 },
    continuation: { id: 'continuation', status: 'running', authorityOwnerRunId: 'owner',
      delegationPolicy: policy({ effectiveStep: 'plus_1', extraAgentLimit: 1 }) },
  }
  const notice = selectDelegationNotice(runs, 'continuation')
  assert.deepEqual(notice.policy, ownerPolicy)
  const html = renderToStaticMarkup(React.createElement(Notice, notice))
  assert.match(html, /Subagents: 2 of 2 used/)
  assert.doesNotMatch(html, /2 of 1 used/)
})

test('an Agents group reads the authority owner grant for a continued run', () => {
  const ownerPolicy = policy({ effectiveStep: 'plus_2' })
  const runs = {
    owner: { id: 'owner', delegationPolicy: ownerPolicy, consumedExtraAgents: 1 },
    continuation: { id: 'continuation', authorityOwnerRunId: 'owner', delegationPolicy: policy({ effectiveStep: 'plus_1' }) },
    single: { id: 'single', delegationPolicy: policy({ effectiveStep: 'off' }) },
  }
  assert.deepEqual(selectDelegationNotice(runs, 'continuation'), { policy: ownerPolicy, consumedExtraAgents: 1 })
  assert.equal(selectDelegationNotice(runs, 'single').policy.effectiveStep, 'off')
  assert.equal(selectDelegationNotice(runs, 'missing'), null)
})

test.after(closeViteSsrLoader)

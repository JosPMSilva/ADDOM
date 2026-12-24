import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let AgentPolicySettings = null

before(async () => {
  AgentPolicySettings = (await ssrLoadRendererModule('/components/settings/AgentPolicySettings.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const render = (agentSettings) => renderToStaticMarkup(React.createElement(AgentPolicySettings, {
  agentSettings, setAgentSettings: () => {},
}))

test('the Agents page leads with three switches and the agents-at-once slider; no capacity or token rows', () => {
  const html = render({ subagentStep: 'off' })
  assert.match(html, /Agent delegation/)
  assert.match(html, /Agents can start subagents/)
  assert.match(html, /data-ui="agent-subagents-enabled"/)
  assert.match(html, /data-ui="agent-live-agents"/)
  assert.equal((html.match(/type="range"/g) || []).length, 1, 'subagent slider is hidden while subagents are off')
  assert.doesNotMatch(html, /data-ui="agent-subagent-step"/)
  assert.doesNotMatch(html, /Capacity|Tokens reserved|Tokens per agent|Tokens per delegation|Rounds per agent/)
  // Advanced stays closed by default.
  assert.doesNotMatch(html, /data-ui="agent-budget-size"/)
})

test('turning subagents on shows the subagents-per-task slider with the saved step', () => {
  const html = render({ subagentStep: 'plus_4', limits: { maxLiveAgents: 12 } })
  assert.equal((html.match(/type="range"/g) || []).length, 2)
  assert.match(html, /data-ui="agent-subagent-step"/)
  assert.match(html, /Subagents per task/)
  assert.match(html, /aria-checked="true" aria-label="Agents can start subagents"/)
  // Agents at once shows the saved number; subagents show the plain count.
  assert.match(html, /aria-valuetext="12"/)
  assert.match(html, /aria-valuetext="4"/)
})

test('a saved number between stops shows at the nearest stop', () => {
  assert.match(render({ limits: { maxLiveAgents: 5 } }), /aria-valuetext="(4|6)"/)
  assert.match(render({ limits: { maxLiveAgents: 40 } }), /aria-valuetext="(32|48)"/)
})

test('Agents settings make no unproven token-budget promise', () => {
  const markup = render({})
  assert.match(markup, /subagents included\./)
  assert.doesNotMatch(markup, /Budget per task|sets what they can spend|agent-budget-size/)
})


import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { normalizeAgentSettings } from '../../src/common/agents/agent-settings.mjs'
import {
  DEFAULT_LOCAL_MODEL_LIMITS,
  isLocalModelProvider,
  localModelSlotAvailable,
  normalizeLocalModelLimits,
} from '../../src/common/agents/agent-local-models.mjs'

let AgentPolicySettings = null

before(async () => {
  AgentPolicySettings = (await ssrLoadRendererModule('/components/settings/AgentPolicySettings.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

test('local models default to one at a time and saved values are bounded', () => {
  assert.deepEqual({ ...DEFAULT_LOCAL_MODEL_LIMITS }, { total: 1, agents: 0, subagents: 0 })
  assert.deepEqual({ ...normalizeAgentSettings({}).localModels }, { total: 1, agents: 0, subagents: 0 })
  assert.deepEqual({ ...normalizeLocalModelLimits({ total: 3, agents: 2, subagents: 1 }) }, { total: 3, agents: 2, subagents: 1 })
  assert.deepEqual({ ...normalizeLocalModelLimits({ total: 'x', agents: -4, subagents: 999 }) }, { total: 1, agents: 0, subagents: 64 })
  assert.equal(normalizeAgentSettings({ localModels: { total: 0 } }).localModels.total, 0, '0 is No limit')
  assert.equal(isLocalModelProvider('ollama'), true)
  assert.equal(isLocalModelProvider('LMStudio'), true)
  assert.equal(isLocalModelProvider('openai'), false)
})

test('the total counts agents, subagents and a local chat reply', () => {
  const limits = { total: 1 }
  assert.deepEqual(localModelSlotAvailable({ limits, live: {} }), { available: true, reason: null })
  // A local main-chat reply holds the only slot: the agent waits.
  assert.equal(localModelSlotAvailable({ limits, live: { chat: 1 } }).reason, 'local_model_total')
  assert.equal(localModelSlotAvailable({ limits, live: { subagents: 1 }, kind: 'agent' }).reason, 'local_model_total')
  assert.equal(localModelSlotAvailable({ limits: { total: 3 }, live: { agents: 1, chat: 1 } }).available, true)
  assert.equal(localModelSlotAvailable({ limits: { total: 0 }, live: { agents: 40, chat: 1 } }).available, true, 'No limit')
})

test('separate agent and subagent caps apply inside the total', () => {
  const limits = { total: 4, agents: 1, subagents: 2 }
  assert.equal(localModelSlotAvailable({ limits, live: { agents: 1 }, kind: 'agent' }).reason, 'local_model_agents')
  assert.equal(localModelSlotAvailable({ limits, live: { agents: 1 }, kind: 'subagent' }).available, true)
  assert.equal(localModelSlotAvailable({ limits, live: { agents: 1, subagents: 2 }, kind: 'subagent' }).reason, 'local_model_subagents')
  assert.equal(localModelSlotAvailable({ limits, live: { agents: 1, subagents: 2, chat: 1 }, kind: 'subagent' }).reason, 'local_model_total')
})

const render = (props) => renderToStaticMarkup(React.createElement(AgentPolicySettings, {
  setAgentSettings: () => {}, ...props,
}))

test('the Local models at once row shows only while a local provider is running', () => {
  const none = render({ agentSettings: {}, providers: [{ id: 'openai', name: 'OpenAI', hasKey: true }] })
  assert.doesNotMatch(none, /data-ui="agent-local-models"/)
  // Local providers need no key; finding one running is what counts.
  const stopped = render({ agentSettings: {}, providers: [{ id: 'ollama', name: 'Ollama', noKeyRequired: true, localAvailable: false }] })
  assert.doesNotMatch(stopped, /data-ui="agent-local-models"/)
  const running = render({ agentSettings: {}, providers: [{ id: 'ollama', name: 'Ollama', noKeyRequired: true, localAvailable: true }] })
  assert.match(running, /data-ui="agent-local-models"/)
  assert.match(running, /Local models at once/)
  assert.match(running, /data-ui="agent-local-models"[\s\S]*?aria-valuetext="1"/)
  const unlimited = render({ agentSettings: { localModels: { total: 0 } }, providers: [{ id: 'lmstudio', noKeyRequired: true, localAvailable: true }] })
  assert.match(unlimited, /data-ui="agent-local-models"[\s\S]*?aria-valuetext="No limit"/)
})

test('the Advanced local caps read as parts of the total, with a hint that they only split it', async () => {
  const { LocalModelsAdvanced } = await ssrLoadRendererModule('/components/settings/AgentLocalModelSettings.jsx')
  const html = renderToStaticMarkup(React.createElement(LocalModelsAdvanced, { limits: { total: 4 }, subagentsOn: true, onChange: () => {} }))
  assert.match(html, /data-ui="agent-local-split-hint">These only split “Local models at once”; they never add to it\.</)
  assert.match(html, /Of these, agents/)
  assert.match(html, /Of these, subagents/)
  assert.doesNotMatch(html, /Local agents at once|Local subagents at once/)
  const agentsOnly = renderToStaticMarkup(React.createElement(LocalModelsAdvanced, { limits: { total: 4 }, subagentsOn: false, onChange: () => {} }))
  assert.doesNotMatch(agentsOnly, /Of these, subagents/)
})

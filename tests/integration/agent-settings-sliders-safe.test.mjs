import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { resolveAgentPolicyFromSettings } from '../../src/common/agents/agent-settings.mjs'
import { createAgentResourceGovernor } from '../../src/main/agents/agent-resource-governor.mjs'
import { createLatestAgentSettingsSave } from '../../src/renderer/components/settings/agent-settings-save.mjs'

let profileForAgentControls = null

before(async () => {
  ({ profileForAgentControls } = await ssrLoadRendererModule('/components/settings/agent-controls-profile.mjs'))
})

after(async () => {
  await closeViteSsrLoader()
})

const quietSnapshot = (parentChildCount) => ({
  descendantCount: parentChildCount + 1,
  parentIsRoot: false,
  parentChildCount,
  queuedCount: 0,
  recentSpawnCount: 0,
  nodeAttemptCount: 0,
  reservedCostUsd: 0,
  spentCostUsd: 0,
  reservedToolCalls: 0,
  runCreatedAt: 0,
})
const childEntry = { depth: 2 }

test('the hidden profile covers both sliders and never drops below Balanced', () => {
  assert.equal(profileForAgentControls(1, 'off'), 'balanced')
  assert.equal(profileForAgentControls(1, 'plus_8'), 'balanced')
  assert.equal(profileForAgentControls(1, 'plus_16'), 'high')
  assert.equal(profileForAgentControls(1, 'very_high'), 'ultra')
  assert.equal(profileForAgentControls(24, 'plus_2'), 'high')
  assert.equal(profileForAgentControls(32, 'off'), 'ultra')
})

test('Agents at once 1 keeps a +16 helper able to start its fifth child after four settled', () => {
  const governor = createAgentResourceGovernor()
  const policy = (defaultProfile) => resolveAgentPolicyFromSettings({
    defaultProfile, subagentStep: 'plus_16', limits: { maxLiveAgents: 1 },
  }).effectiveLimits
  const limits = policy(profileForAgentControls(1, 'plus_16'))
  assert.equal(limits.maxLiveAgents, 1)
  const fifth = governor.evaluateAdmission({ entry: childEntry, limits, snapshot: quietSnapshot(4), now: 0 })
  assert.deepEqual(fifth, { admitted: true, reason: null })
  // The conservative profile would refuse the same agent.
  const before = governor.evaluateAdmission({ entry: childEntry, limits: policy('conservative'), snapshot: quietSnapshot(4), now: 0 })
  assert.equal(before.reason, 'max_fan_out')
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('an older failed save never undoes a newer accepted one', async () => {
  const save = createLatestAgentSettingsSave()
  const writes = [deferred(), deferred()]
  let shown = 'start'
  const states = []
  let call = 0
  const run = (next, previous) => save({
    next, previous, apply: (value) => { shown = value }, write: () => writes[call++].promise,
    onState: (state) => states.push(state),
  })
  const first = run('1 / plus_16', '8 / plus_16')
  const second = run('1 / plus_8', '1 / plus_16')
  writes[0].reject(new Error('disk'))
  writes[1].resolve()
  assert.deepEqual(await Promise.all([first, second]), [false, true])
  assert.equal(shown, '1 / plus_8')
  assert.deepEqual(states, ['saving', 'saving', 'saved'])
})

test('the latest failed save still rolls back and reports the error', async () => {
  const save = createLatestAgentSettingsSave()
  let shown = 'start'
  const states = []
  const ok = await save({ next: 'b', previous: 'a', apply: (value) => { shown = value },
    write: async () => { throw new Error('disk') }, onState: (state) => states.push(state) })
  assert.equal(ok, false)
  assert.equal(shown, 'a')
  assert.deepEqual(states, ['saving', 'error'])
})

test('both sliders lock while a save is running', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/settings/AgentPolicySettings.jsx', import.meta.url), 'utf8')
  const sliders = source.split('<AgentStepSlider').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('/>')))
  assert.equal(sliders.length, 2)
  for (const slider of sliders) assert.match(slider, /disabled=\{saveState === 'saving'\}/)
})

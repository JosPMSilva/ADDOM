import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  REMOTE_MODEL_LIST_TTL_MS,
  __testApplyDynamicRemoteModels,
} from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import {
  CHAT_COMPANION_JOBS,
  createSingletonChatCompanionView,
  isChatCompanionViewVisible,
  normalizeChatCompanion,
  openChatCompanionView,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('a remote model list is read again once it is an hour old, so new models show without a refresh button', async () => {
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return [{ id: `model-${calls}`, label: `Model ${calls}` }]
  }
  const entry = () => ({ id: 'expiry-fixture', models: [] })
  const realNow = Date.now
  try {
    const first = entry()
    await __testApplyDynamicRemoteModels(first, { fetcher })
    assert.equal(calls, 1)
    const cached = entry()
    await __testApplyDynamicRemoteModels(cached, { fetcher })
    assert.equal(calls, 1)
    assert.ok(cached.models.some((model) => model.id === 'model-1'))
    Date.now = () => realNow() + REMOTE_MODEL_LIST_TTL_MS + 1000
    const expired = entry()
    await __testApplyDynamicRemoteModels(expired, { fetcher })
    assert.equal(calls, 2)
    assert.ok(expired.models.some((model) => model.id === 'model-2'))
    // An hour later the provider is down: the last list stays rather than the curated fallback.
    Date.now = () => realNow() + 2 * REMOTE_MODEL_LIST_TTL_MS + 2000
    const failed = entry()
    await __testApplyDynamicRemoteModels(failed, { fetcher: async () => { throw new Error('offline') } })
    assert.ok(failed.models.some((model) => model.id === 'model-2'))
    assert.equal(failed.modelSource, 'dynamic')
  } finally {
    Date.now = realNow
  }
})

test('opening the model picker reads the provider list again without a loading state', () => {
  const menus = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  assert.match(menus, /if \(providerMenuOpen \|\| effectiveModelMenuOpen\) void useVaultStore\.getState\(\)\.reloadProvidersQuietly\(\)/)
  // That read also probes the local servers, so the picker does not probe them a second time.
  assert.doesNotMatch(menus, /refreshLocalProviders/)
  const store = read('src/renderer/store/useVaultStore.js')
  assert.match(store, /reloadProvidersQuietly: async \(\) => \{[\s\S]*?getProviders\(false\)/)
})

test('Commands is a side panel view, one for every thread', () => {
  assert.equal(normalizeChatCompanion('jobs'), CHAT_COMPANION_JOBS)
  assert.deepEqual(createSingletonChatCompanionView('jobs'), { key: 'jobs', type: 'jobs', label: 'Commands' })
  const shown = openChatCompanionView({}, createSingletonChatCompanionView(CHAT_COMPANION_JOBS))
  assert.equal(isChatCompanionViewVisible(shown, CHAT_COMPANION_JOBS), true)
  const app = read('src/renderer/App.jsx')
  assert.match(app, /if \(view\.type === CHAT_COMPANION_JOBS\) \{[\s\S]*?<BackgroundJobsCompanionViewLazy\b[^>]*\/>/)
  // The command palette's Commands command opens the panel.
  assert.match(read('src/renderer/components/ChatPanel.jsx'), /setActiveChatCompanion\(CHAT_COMPANION_JOBS\)/)
})

test('a job output can be copied, and its toggle is an icon named for what it does', () => {
  assert.match(read('src/renderer/components/chat/BackgroundJobOutput.jsx'), /<CopyBlockButton\s+text=\{state\.output\}/)
  const row = read('src/renderer/components/chat/BackgroundJobRow.jsx')
  assert.match(row, /data-ui="background-job-output-toggle"/)
  assert.match(row, /aria-label=\{expanded\s*\? t\('backgroundJobs\.hideOutput'/)
})

test('the header button and the Commands panel share one commands poll', () => {
  const hook = read('src/renderer/components/chat/usePanelCommands.js')
  // One module-level timer for every view, started by the first and stopped by the last.
  assert.equal(hook.match(/setInterval\(/g)?.length, 1)
  assert.match(hook, /if \(views\.size === 1\) start\(\)/)
  assert.match(hook, /if \(views\.size === 0\) stop\(\)/)
  // Each view gets only its own threads' rows from the shared read.
  assert.match(hook, /rows\.filter\(\(row\) => owned\.has\(String\(row\?\.threadId/)
  // Clearing finished rows refreshes every view at once, the header included.
  assert.match(read('src/renderer/components/chat/BackgroundJobsCompanionView.jsx'), /refreshCommands\(\)/)
  assert.match(hook, /refreshCommands: refreshPanelCommands/)
})

test('a running row ticks its time every second instead of waiting for the list to refresh', () => {
  const row = read('src/renderer/components/chat/BackgroundJobRow.jsx')
  const clock = row.slice(row.indexOf('function RunningTime'), row.indexOf('export default function BackgroundJobRow'))
  assert.match(clock, /setInterval\(\(\) => setNow\(Date\.now\(\)\), 1000\)/)
  assert.match(clock, /return \(\) => clearInterval\(timer\)/)
  assert.match(row, /\{active\s*\? <RunningTime job=\{job\} \/>/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as browser from '../../src/main/tools/browser-tool.mjs'
import * as tabs from '../../src/main/tools/browser-tool-tabs.mjs'
import { createBrowserContextWiring } from '../../src/main/tools/browser-context-wiring.mjs'
import { configureBrowserContextHost, runBrowserContextEffect } from '../../src/main/tools/browser-context-host.mjs'
import { createBrowserTabStore } from '../../src/main/tools/browser-tab-store.mjs'
import { registerBrowserPreviewHandlers } from '../../src/main/ipc-handlers/browser-preview.mjs'
import { EventEmitter } from 'node:events'
import { prepareBrowserContextDispatch } from '../../src/main/tools/browser-context-host.mjs'
import { markSummaryRequestRow } from '../../src/common/chat/turn-user-message.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-dispatch-'))
process.env.ADDOM_USER_DATA_PATH = path.join(scratch, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
// Typed evidence as the recorded sources carry it.
const recordedEvidence = threadId => readContinuitySources({ threadId }).sources.flatMap(s => (s.meta?.executionFacts || [])
  .map(fact => ({ factType: fact.type, payload: fact.payload, sourceEventId: s.eventId, sourceTurnId: s.turnId })))
const { createStreamWithTools, __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const root = path.join(scratch, 'project')
fs.mkdirSync(root)
fs.writeFileSync(path.join(root, 'a.html'), '<title>Mock A</title><input id="q"><select id="choice"><option>A</option><option>B</option></select><form method="post"><button id="send">Send</button></form>')
const { activeThread: { id: threadId } } = registerProject(root)
const options = { threadId, turnId: 'browser-turn', userDataPath: path.join(scratch, 'browser') }
const facts = () => recordedEvidence(threadId).filter(f => f.factType === 'browser_action' && f.payload.phase === 'settled')
const tabStoreFile = path.join(scratch, 'tabs.json')
browser.configureBrowserTabStore(createBrowserTabStore({ file: tabStoreFile }))
const writeTimes = []
configureBrowserContextHost(createBrowserContextWiring({ host: { ...browser, ...tabs }, appendEvent: (id, event) => {
  const before = performance.now(), result = appendEvent(id, event)
  writeTimes.push({ action: event.meta.executionFacts[0].payload.action, milliseconds: performance.now() - before })
  return result
} }))
test.after(async () => {
  configureBrowserContextHost(null)
  __resetCreateStreamWithToolsForTests()
  await browser.closeAllBrowserTools()
  browser.configureBrowserTabStore(null)
  closeDb()
})

test('registered browser actions persist effects at the real host boundary', async t => {
  appendEvent(threadId, { turnId: options.turnId, kind: 'user_message', role: 'user', content: 'Use two tabs and submit the checkout once' })
  await browser.browserAction(root, { action: 'open_file', path: 'a.html' }, options)
  await browser.browserAction(root, { action: 'type', selector: '#q', text: 'private text' }, options)
  await browser.browserAction(root, { action: 'select_option', selector: '#choice', value: 'B' }, options)
  await browser.browserAction(root, { action: 'execute_js', code: 'document.body.dataset.checked = "yes"' }, options)
  await browser.browserAction(root, { action: 'new_tab' }, options)
  const session = browser.getBrowserToolSession(options)
  const addedId = tabs.tabIdOf(session.page)
  await browser.browserAction(root, { action: 'switch_tab', tab: 1 }, options)
  const beforeClick = performance.now()
  await browser.browserAction(root, { action: 'click', selector: '#send' }, options)
  const clickMs = performance.now() - beforeClick, writes = writeTimes.filter(w => w.action === 'click')
  assert.equal(writes.length, 3)
  t.diagnostic(JSON.stringify({ clickMs, durableWrites: writes.length, durableWriteMs: writes.reduce((n, w) => n + w.milliseconds, 0) }))
  const recorded = facts()
  for (const action of ['open_file', 'type', 'select_option', 'execute_js', 'new_tab', 'switch_tab', 'click']) {
    assert.ok(recorded.some(f => f.payload.action === action && f.payload.outcome === 'completed'), action)
  }
  assert.equal(recorded.find(f => f.payload.action === 'new_tab').payload.affectedTabId, addedId)
  assert.equal(recorded.find(f => f.payload.action === 'click').payload.effects.formSubmission, true)
  assert.ok(!JSON.stringify(recorded).includes('private text'))
  assert.ok(!listTimeline(threadId).some(e => e.kind === 'browser_action'))
})

test('earlier turns keep their snapshot in place, and a summary prompt is not a turn', async () => {
  let outgoing
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => { outgoing = messages; return { text: 'fixture' } })
  const blocks = rows => rows.flatMap((m, i) => m.addomContext?.kind === 'browser_runtime_state' ? [i] : [])
  const ask = (turnId, content) => ({ role: 'user', content, addomHistory: { turnId } })
  const send = (rows, turnId, summary = false) => createStreamWithTools('anthropic', 'synthetic', rows, { model: 'fixture', maxOutputTokens: 2000,
    ...(summary ? { requestContext: { threadId, turnId } } : { contextOwner: { threadId, turnId } }), contextBudget: { modelWindowTokens: 14000 } }, () => {})
  const one = [ask('cache-1', 'Open the page'), { role: 'assistant', content: 'Opened' }]
  await send(one, 'cache-1')
  const first = outgoing
  const two = [...one, ask('cache-2', 'Read it again')]
  await send(two, 'cache-2')
  assert.deepEqual(outgoing.slice(0, first.length), first, 'an unchanged state adds no snapshot and moves none')
  assert.deepEqual(blocks(outgoing), [0])
  const second = outgoing
  await browser.browserAction(root, { action: 'new_tab' }, options)
  const three = [...two, { role: 'assistant', content: 'Read' }, ask('cache-3', 'Use the new tab')]
  await send(three, 'cache-3')
  assert.deepEqual(outgoing.slice(0, second.length), second, 'a changed state never moves the earlier snapshot')
  assert.deepEqual(blocks(outgoing), [0, 5])
  assert.notEqual(outgoing[5].content, outgoing[0].content)
  const chat = outgoing, prompt = markSummaryRequestRow({ role: 'user', content: 'Summarize' })
  await send([...three, prompt], 'cache-3', true)
  assert.deepEqual(outgoing.slice(0, chat.length), chat, 'the summary request extends the chat request')
  const map = outgoing
  await send([...three, prompt, { role: 'assistant', content: 'Draft' }, markSummaryRequestRow({ role: 'user', content: 'Check' })], 'cache-3', true)
  assert.deepEqual(outgoing.slice(0, map.length), map, 'the check extends the summary request')
  assert.deepEqual(blocks(outgoing), [0, 5])
})

test('between-turn UI switches and closes are durable state events and refresh on the next dispatch', async () => {
  const session = browser.getBrowserToolSession(options), count = facts().length
  for (const [action, effect] of [['switch_tab', () => browser.switchBrowserToolTab(session, 1)],
    ['close_tab', () => browser.closeBrowserToolTab(session, 2)]]) {
    await runBrowserContextEffect({ session, action, options: { threadId, actor: 'user' }, target: { kind: 'tab', id: action === 'switch_tab' ? 1 : 2 } }, effect)
  }
  const ui = facts().slice(count)
  assert.equal(ui.length, 2)
  assert.ok(ui.every(f => f.payload.actor === 'user' && f.sourceTurnId.startsWith('browser-ui:')))
})

test('restored tab ids and the persisted epoch still link to pre-compaction effects', async () => {
  const oldEpoch = browser.getBrowserTabEpoch(options), count = facts().length
  await browser.closeAllBrowserTools({ keepTabs: true })
  browser.configureBrowserTabStore(createBrowserTabStore({ file: tabStoreFile }))
  const restored = await browser.openBrowserToolPage(options, { reveal: false })
  assert.equal(browser.getBrowserTabEpoch(options), oldEpoch)
  assert.equal(facts().length, count, 'restoring does not replay actions')
  const state = tabs.listSessionTabs(restored)
  assert.equal(state[0].id, 1)
  assert.equal(state[0].loaded, false)
  assert.ok(facts().some(f => f.payload.browserSessionGeneration === oldEpoch && f.payload.tabId === state[0].id))
  await browser.browserAction(root, { action: 'new_tab' }, options)
  assert.ok(tabs.tabIdOf(restored.page) > 2)
  assert.equal(facts().at(-1).payload.browserSessionGeneration, oldEpoch)
})

test('registered panel housekeeping degrades on evidence failure; markers are durable but never execution facts or user requests', async () => {
  const session = browser.getBrowserToolSession(options), beforeFacts = facts().length
  const markers = []
  configureBrowserContextHost(createBrowserContextWiring({ host: { ...browser, ...tabs }, appendEvent: (id, event) => {
    if (event.meta.executionFacts) throw new Error('Synthetic evidence write refusal')
    markers.push(event)
    return appendEvent(id, event)
  } }))
  const sender = Object.assign(new EventEmitter(), { mainFrame: {}, send() {}, isDestroyed: () => false })
  const manager = registerBrowserPreviewHandlers({ ipcMain: { handle() {}, on() {} }, getMainWindow: () => ({ webContents: sender }) })
  await manager.attach({ threadId, sender, display: { width: 600, height: 400, scale: 1 } })
  try {
    const initialIds = tabs.listSessionTabs(session).map(t => t.id)
    let state = await manager.tab({ threadId, action: 'new' })
    const addedId = tabs.tabIdOf(session.page)
    assert.equal(state.tabs.length, initialIds.length + 1)
    state = await manager.tab({ threadId, action: 'switch', tabId: initialIds[0] })
    assert.equal(state.tabs.find(t => t.active).id, initialIds[0])
    state = await manager.tab({ threadId, action: 'move', tabId: addedId, index: 0 })
    assert.equal(state.tabs[0].id, addedId)
    state = await manager.openLocalFile({ threadId, root, relPath: 'a.html' })
    assert.equal(state.error, '')
    state = await manager.tab({ threadId, action: 'close', tabId: addedId })
    assert.equal(state.error, '')
    assert.deepEqual(state.tabs.map(t => t.id), initialIds)
    assert.equal(state.recording.unrecordedCount, 5)
    assert.equal(state.recording.lastMarkerPersisted, true)
    assert.equal(markers.length, 5)
    assert.ok(markers.every(e => e.meta.unrecordedUserTabAction && !e.meta.executionFacts))
    assert.equal(facts().length, beforeFacts)
    const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
    const sources = readContinuitySources({ threadId }).sources.filter(s => s.meta?.unrecordedUserTabAction)
    assert.equal(sources.length, 5)
    assert.ok(!listTimeline(threadId).some(e => e.meta?.unrecordedUserTabAction))
    assert.ok(!recordedEvidence(threadId).some(f => sources.some(s => s.eventId === f.sourceEventId)), 'markers establish no facts, including user requests')
    const outgoing = prepareBrowserContextDispatch({ threadId, messages: [{ role: 'user', content: 'Continue' }] })
    const fresh = JSON.parse(outgoing.find(m => m.addomContext?.kind === 'browser_runtime_state').content.split('\n').at(-2))
    assert.deepEqual(fresh.tabs.map(t => [t.id, t.active]), state.tabs.map(t => [t.id, t.active]))
    assert.equal(fresh.recording.reason, 'unrecorded_user_tab_action')
  } finally { await manager.detach({ threadId }) }
})

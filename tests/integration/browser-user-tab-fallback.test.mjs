import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createBrowserContextWiring } from '../../src/main/tools/browser-context-wiring.mjs'
import { configureBrowserContextHost, runBrowserContextEffect } from '../../src/main/tools/browser-context-host.mjs'
import * as tabs from '../../src/main/tools/browser-tool-tabs.mjs'

function fixture({ failAt = 0, allWritesFail = false, identityFails = false } = {}) {
  const page = name => Object.assign(new EventEmitter(), {
    url: () => `https://${name}.example/`, title: async () => name, isClosed: () => false,
  })
  const a = page('a'), b = page('b'), session = { key: 'chat', page: a,
    tabEpoch: '00000000-0000-4000-8000-000000000007' }
  tabs.addSessionTab(session, a, { id: 1 }); tabs.addSessionTab(session, b, { id: 2 })
  const persisted = []
  let writes = 0, live = true
  const wiring = createBrowserContextWiring({ host: { ...tabs,
    getBrowserToolSession: () => live ? session : null,
    getBrowserTabEpoch: () => identityFails ? '' : session.tabEpoch,
  }, appendEvent: async (_thread, event) => {
    if (allWritesFail || ++writes === failAt) throw new Error('Synthetic storage failure')
    persisted.push(structuredClone(event))
  } })
  configureBrowserContextHost(wiring)
  const run = (action, effect, actor = 'user') => runBrowserContextEffect({ session,
    options: { actor, turnId: actor === 'assistant' ? 'turn' : '' }, action, target: { kind: 'tab', id: 2 } }, effect)
  const snapshot = () => JSON.parse(wiring.prepareDispatch({ threadId: 'chat', messages: [] }).at(-1).content.split('\n').at(-2))
  return { a, b, session, wiring, run, snapshot, persisted, closeSession: () => { live = false } }
}
test.afterEach(() => configureBrowserContextHost(null))

test('the user can switch and close tabs with storage unavailable; the next snapshot is fresh and no facts are invented', async () => {
  const f = fixture({ allWritesFail: true })
  let calls = 0
  await f.run('switch_tab', () => { calls++; f.session.page = f.b })
  assert.equal(f.snapshot().tabs.find(t => t.active).id, 2)
  await f.run('close_tab', () => { calls++; tabs.removeSessionTab(f.session, f.b); f.session.page = f.a })
  const snapshot = f.snapshot()
  assert.deepEqual(snapshot.tabs.map(t => t.id), [1])
  assert.equal(snapshot.recording.state, 'incomplete')
  assert.equal(snapshot.recording.reason, 'unrecorded_user_tab_action')
  assert.equal(snapshot.recording.unrecordedCount, 2)
  assert.equal(snapshot.recording.lastMarkerPersisted, false)
  assert.equal(calls, 2)
  assert.deepEqual(f.persisted, [])
})

test('identity failure still supplies fresh tabs without inventing a verified epoch', async () => {
  const f = fixture({ identityFails: true })
  await f.run('switch_tab', () => { f.session.page = f.b })
  const snapshot = f.snapshot()
  assert.equal(snapshot.tabs.find(t => t.active).id, 2)
  assert.equal(snapshot.identityState, 'unavailable')
  assert.equal(snapshot.browserSessionGeneration, undefined)
  assert.equal(snapshot.recording.lastMarkerPersisted, true)
  assert.equal(f.persisted.length, 1)
  assert.equal(f.persisted[0].meta.unrecordedUserTabAction.type, 'unrecorded_user_tab_action')
  assert.equal(f.persisted[0].meta.executionFacts, undefined)
})

test('prepared/dispatched/settled write failures never repeat a UI effect or forge its completed fact', async () => {
  for (const failAt of [1, 2, 3]) {
    const f = fixture({ failAt })
    let calls = 0
    assert.equal(await f.run('switch_tab', () => { calls++; f.session.page = f.b; return 'switched' }), 'switched')
    assert.equal(calls, 1)
    const facts = f.persisted.flatMap(e => e.meta.executionFacts || [])
    assert.ok(facts.every(fact => fact.payload.outcome !== 'completed'))
    assert.ok(f.persisted.some(e => e.meta.unrecordedUserTabAction))
    assert.equal(f.snapshot().tabs.find(t => t.active).id, 2)
  }
})

test('agent housekeeping remains fail-closed, and user upload is outside the fallback', async () => {
  for (const [actor, action] of [['assistant', 'switch_tab'], ['assistant', 'new_tab'], ['user', 'upload_file']]) {
    const f = fixture({ allWritesFail: true })
    let calls = 0
    await assert.rejects(f.run(action, () => { calls++ }, actor), { code: 'browser_evidence_unavailable' })
    assert.equal(calls, 0)
    assert.equal(f.snapshot().recording, undefined)
  }
})

test('real operation failures retain their error and are never retried, even in degraded mode', async () => {
  for (const allWritesFail of [false, true]) {
    const f = fixture({ allWritesFail })
    let calls = 0
    const failure = Object.assign(new Error('Tabs could not be saved'), { code: 'browser_tabs_not_saved' })
    await assert.rejects(f.run('new_tab', () => { calls++; throw failure }), error => error === failure)
    assert.equal(calls, 1)
  }
})

test('move housekeeping is recorded when healthy and still runs when recording fails', async () => {
  for (const allWritesFail of [false, true]) {
    const f = fixture({ allWritesFail })
    await f.run('move_tab', () => tabs.moveSessionTab(f.session, 2, 0))
    assert.deepEqual(f.snapshot().tabs.map(t => t.id), [2, 1])
    if (!allWritesFail) assert.equal(f.persisted.at(-1).meta.executionFacts[0].payload.action, 'move_tab')
  }
})

test('closing the final tab preserves an explicit closed snapshot and a non-durable warning', async () => {
  const f = fixture({ allWritesFail: true })
  await f.run('close_tab', () => { f.closeSession(); f.session.page = null })
  const current = f.snapshot()
  assert.equal(current.state, 'closed')
  assert.deepEqual(current.tabs, [])
  assert.equal(current.recording.reason, 'unrecorded_user_tab_action')
  assert.deepEqual(f.persisted, [])
  assert.deepEqual(f.wiring.prepareDispatch({ threadId: 'chat', ownerKind: 'agent', messages: [] }), [])
})

test('agent settlement failures still reject with durable unknown evidence and no UI fallback', async () => {
  const f = fixture({ failAt: 3 })
  let calls = 0
  await assert.rejects(f.run('switch_tab', () => { calls++; return 'switched' }, 'assistant'), /storage failure/)
  assert.equal(calls, 1)
  assert.equal(f.persisted.at(-1).meta.executionFacts[0].payload.outcome, 'unknown')
  assert.equal(f.snapshot().recording, undefined)
  assert.ok(f.persisted.every(e => !e.meta.unrecordedUserTabAction))
})

test('a long unrecorded UI session keeps only bounded current warning state', async () => {
  const f = fixture({ allWritesFail: true })
  for (let i = 0; i < 500; i++) await f.run('switch_tab', () => { f.session.page = i % 2 ? f.a : f.b })
  const snapshot = f.snapshot()
  assert.equal(snapshot.recording.unrecordedCount, 500)
  assert.ok(JSON.stringify(snapshot.recording).length < 350)
  assert.equal(snapshot.tabs.find(t => t.active).id, 1)
  assert.deepEqual(f.persisted, [])
})

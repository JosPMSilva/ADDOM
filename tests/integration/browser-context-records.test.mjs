import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createBrowserContextService } from '../../src/main/chat/continuity/browser-runtime-context.mjs'
import { createBrowserContextWiring } from '../../src/main/tools/browser-context-wiring.mjs'
import { assembleContext, countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-browser-context-records-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
// Typed evidence as the recorded sources carry it.
const recordedEvidence = threadId => readContinuitySources({ threadId }).sources.flatMap(s => (s.meta?.executionFacts || [])
  .map(fact => ({ factType: fact.type, payload: fact.payload, sourceEventId: s.eventId, sourceTurnId: s.turnId })))
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('ephemeral snapshots count toward the dispatched budget but never become recorded user requests', () => {
  const threadId = registerProject(path.join(scratch, 'ephemeral')).activeThread.id
  const service = createBrowserContextService({ getSession: () => ({}),
    listTabs: () => [{ id: 1, title: 'Untrusted title', url: 'https://a.example/', active: true }] })
  const message = service.refreshMessages([], threadId)[0]
  const assembled = assembleContext({ currentMessages: [{ role: 'user', content: 'Continue' }, message], budget: { modelWindowTokens: 8000 } })
  assert.equal(assembled.status, 'ready')
  assert.ok(assembled.messages.some(m => m.addomContext?.kind === 'browser_runtime_state'))
  assert.ok(assembled.inputTokens >= countContextEnvelope([message]))
  const blocked = assembleContext({ currentMessages: [message], budget: { modelWindowTokens: 32 } })
  assert.equal(blocked.status, 'blocked')
  // A host dispatch capture must not turn its passive runtime block into history.
  appendEvent(threadId, { turnId: 'turn', kind: 'user_message', role: 'user', content: message.content,
    meta: { contextEvidence: { version: 1, message } } })
  assert.equal(readContinuitySources({ threadId }).sources.length, 0)
  assert.equal(recordedEvidence(threadId).length, 0)
  assert.equal(listTimeline(threadId).length, 0)
  appendEvent(threadId, { turnId: 'turn', kind: 'user_message', role: 'user', content: message.content })
  assert.equal(readContinuitySources({ threadId }).sources.length, 1, 'literal user text is recorded as a user message')
})

test('prepared host wiring durably writes browser effects and assembles fresh state without recording it', () => {
  const threadId = registerProject(path.join(scratch, 'prepared-wiring')).activeThread.id
  const request = 'Continue the checkout plan without submitting twice'
  appendEvent(threadId, { turnId: 'turn', kind: 'user_message', role: 'user', content: request })
  const page = { url: () => 'https://shop.example/cart', isClosed: () => false }
  const session = { page, tabEpoch: '00000000-0000-4000-8000-000000000009' }
  const wiring = createBrowserContextWiring({ appendEvent, host: {
    getBrowserToolSession: options => options.threadId === threadId ? session : null,
    getBrowserTabEpoch: () => session.tabEpoch,
    listSessionTabs: () => [{ id: 5, title: 'Cart', active: true, url: page.url() }],
    tabIdOf: () => 5,
    notePageSource: (receipt, currentPage) => Object.assign(receipt, { page: currentPage, id: 5, url: currentPage.url() }),
  } })
  return wiring.captureAction({ threadId, turnId: 'turn', action: 'submit', target: { kind: 'none' } })(async ({ dispatched }) => {
    await dispatched()
    return { value: 'submitted', urlAfter: 'https://shop.example/receipt' }
  }).then(() => {
    const facts = recordedEvidence(threadId).filter(f => f.factType === 'browser_action')
    assert.equal(facts.length, 3)
    assert.equal(facts.at(-1).payload.outcome, 'completed')
    const currentMessages = wiring.prepareDispatch({ threadId, messages: [{ role: 'user', content: request }] })
    const result = assembleContext({ currentMessages, facts, budget: { modelWindowTokens: 8000 }, activeTurnId: 'turn' })
    assert.equal(result.status, 'ready')
    assert.ok(result.messages.some(m => m.role === 'user' && m.content === request))
    assert.equal(result.messages.filter(m => m.addomContext?.kind === 'browser_runtime_state').length, 1)
    assert.equal(readContinuitySources({ threadId }).sources.filter(s => s.kind === 'browser_action').length, 3)
    assert.ok(!readContinuitySources({ threadId }).sources.some(s => String(s.content).includes('addom_browser_runtime')))
  })
})

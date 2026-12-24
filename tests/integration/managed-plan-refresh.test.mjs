import test from 'node:test'
import assert from 'node:assert/strict'
import { subscribeManagedPlanReads } from '../../src/renderer/components/chat/managed-plan-refresh.mjs'

function fakeChatApi() {
  const listeners = { lifecycle: new Set(), documentReady: new Set(), toolResult: new Set() }
  const on = (set) => (cb) => { set.add(cb); return () => set.delete(cb) }
  return {
    listeners,
    onPlanLifecycleEvent: on(listeners.lifecycle),
    onPlanDocumentReady: on(listeners.documentReady),
    onToolResult: on(listeners.toolResult),
    lifecycle: (payload) => { for (const cb of listeners.lifecycle) cb(payload) },
    documentReady: (payload) => { for (const cb of listeners.documentReady) cb(payload) },
    toolResult: (payload) => { for (const cb of listeners.toolResult) cb(payload) },
  }
}

test('the plan view reads its plan again after a task_list_write in its thread and after its own lifecycle events', () => {
  const api = fakeChatApi()
  let reads = 0
  const unsubscribe = subscribeManagedPlanReads(api, { threadId: 'thread-one', planId: 'plan-one' }, () => { reads += 1 })

  // Execute records an approved plan's progress through the task list, which emits no plan event.
  api.toolResult({ toolName: 'task_list_write', threadId: 'thread-one' })
  assert.equal(reads, 1)
  api.lifecycle({ threadId: 'thread-one', planId: 'plan-one', kind: 'plan_updated' })
  assert.equal(reads, 2)

  api.toolResult({ toolName: 'task_list_write', threadId: 'thread-two' })
  api.toolResult({ toolName: 'read_file', threadId: 'thread-one' })
  api.lifecycle({ threadId: 'thread-one', planId: 'plan-two' })
  api.lifecycle({ threadId: 'thread-two', planId: 'plan-one' })
  assert.equal(reads, 2)

  unsubscribe()
  assert.equal(api.listeners.lifecycle.size, 0)
  assert.equal(api.listeners.documentReady.size, 0)
  assert.equal(api.listeners.toolResult.size, 0)
  api.toolResult({ toolName: 'task_list_write', threadId: 'thread-one' })
  assert.equal(reads, 2)
})

// A written revision is announced as plan_document_ready on its own channel. The view that missed it kept the
// revision it opened with, and Implement then failed as stale.
test('the plan view reads its plan again when a new revision of it is written', () => {
  const api = fakeChatApi()
  let reads = 0
  subscribeManagedPlanReads(api, { threadId: 'thread-one', planId: 'plan-one' }, () => { reads += 1 })
  api.documentReady({ kind: 'plan_document_ready', threadId: 'thread-one', planId: 'plan-one', revision: 3 })
  assert.equal(reads, 1)
  api.documentReady({ kind: 'plan_document_ready', threadId: 'thread-one', planId: 'plan-two', revision: 1 })
  api.documentReady({ kind: 'plan_document_ready', threadId: 'thread-two', planId: 'plan-one', revision: 1 })
  assert.equal(reads, 1)
})

test('a bridge without the events subscribes to nothing', () => {
  assert.doesNotThrow(() => subscribeManagedPlanReads(undefined, { threadId: 't', planId: 'p' }, () => {})())
})

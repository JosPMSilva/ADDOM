import test from 'node:test'
import assert from 'node:assert/strict'

import { createRendererReadySignal } from '../../src/main/quit-window-restore.mjs'
import { resolveProjectActivationThreadId } from '../../src/renderer/store/workspace-target-activation.mjs'

test('the renderer is ready from its report until the next window, and a waiter hears the next report', async () => {
  const signal = createRendererReadySignal()
  assert.equal(signal.isReady(), false)
  signal.notify()
  assert.equal(signal.isReady(), true)
  signal.reset()
  assert.equal(signal.isReady(), false)
  const waiting = signal.wait(1000)
  signal.notify()
  assert.equal(await waiting, true)
  signal.reset()
  assert.equal(await signal.wait(1), false)
})

test('a project opens on the thread asked for, then its last open one, then the first', () => {
  const threads = [{ id: 'a' }, { id: 'b' }]
  assert.equal(resolveProjectActivationThreadId({ id: 'x' }, { activeThreadId: 'b' }, threads), 'x')
  assert.equal(resolveProjectActivationThreadId(null, { activeThreadId: 'b' }, threads), 'b')
  assert.equal(resolveProjectActivationThreadId(null, { activeThreadId: 'gone' }, threads), 'a')
  assert.equal(resolveProjectActivationThreadId(null, null, []), null)
})

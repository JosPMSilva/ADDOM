import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequestApprovalHandler } from '../../src/main/chat/approval-flow.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'

function unavailableDecisionStore() {
  const ipc = new EventEmitter(), sender = new EventEmitter()
  sender.id = 1
  const sent = []
  sender.send = (channel, payload) => {
    sent.push({ channel, payload })
    if (channel === 'v1:tool:approval-request') setImmediate(() => ipc.emit(payload.responseChannel, { sender }, { decision: 'approved' }))
  }
  const requestApproval = createRequestApprovalHandler({ ipcMainRef: ipc,
    recordDecisionFn: () => { throw new Error('disk full') } })
  return { sender, ipc, sent, requestApproval }
}

test('an unsaved chat approval propagates to a clear terminal chat error', { timeout: 3000 }, async () => {
  const fixture = unavailableDecisionStore(), sent = [], persisted = [], states = []
  let failure
  try {
    await resolveToolApprovalForStep({ sender: fixture.sender, wid: 1,
      tc: { id: 'call', name: 'fetch_page', input: { url: 'https://example.com/' } },
      toolInput: { url: 'https://example.com/' }, toolEventInput: { url: 'https://example.com/' },
      stepId: 'step', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: 'thread', activeTurnId: 'turn',
      projectFolder: process.cwd(), loop: {}, settings: { permissionMode: 'ask', commandSafety: {} },
      send: () => {}, persistTimelineEvent: () => {}, requestApprovalFn: fixture.requestApproval })
    assert.fail('No execution may follow a failed decision write')
  } catch (error) { failure = error }
  // The chat-stream handler's outer catch delivers this same failure via emitStreamFailure.
  emitStreamFailure({ outerErr: failure, providerId: 'anthropic',
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    sendTurnState: (state, payload) => states.push({ state, payload }) })
  assert.equal(failure.code, 'approval_decision_persistence_failed')
  assert.equal(persisted[0].kind, 'chat_error')
  assert.match(sent.find(e => e.channel === 'chat:error').payload.message, /decision could not be saved.*not run/)
  assert.deepEqual(states.map(s => [s.state, s.payload.status]), [['completed', 'error']])
  assert.equal(fixture.ipc.eventNames().length, 0)
})

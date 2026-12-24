import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequestApprovalHandler, openApprovalRequestsFor, releaseApprovalsForFullAccess } from '../../src/main/chat/approval-flow.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'

function fixture(threadId) {
  const ipc = new EventEmitter()
  const sender = new EventEmitter()
  const sent = []
  const recorded = []
  sender.id = `sender_${threadId}`
  sender.send = (channel, payload) => sent.push({ channel, payload })
  const requestApproval = createRequestApprovalHandler({ ipcMainRef: ipc, recordDecisionFn: (decision) => recorded.push(decision) })
  const loop = { abortController: new AbortController() }
  const decide = (name, input) => resolveToolApprovalForStep({
    sender, wid: 1, tc: { id: 'call', name, input }, toolInput: input, toolEventInput: input,
    stepId: 'step', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: threadId, activeTurnId: 'turn',
    projectFolder: process.cwd(), loop, settings: { permissionMode: 'ask', commandSafety: {} },
    send: () => {}, persistTimelineEvent: () => {}, requestApprovalFn: requestApproval,
  })
  const cards = () => sent.filter((entry) => entry.channel === 'v1:tool:approval-request')
  const waiting = async () => {
    while (openApprovalRequestsFor(sender.id).length === 0) await new Promise((resolve) => setImmediate(resolve))
  }
  return { ipc, sent, recorded, loop, sender, decide, cards, waiting }
}

test('switching to Full access settles the request already on screen, without recording a user decision', { timeout: 10_000 }, async () => {
  const { sent, recorded, sender, decide, cards, waiting } = fixture('thread_switch')
  const outcome = decide('fetch_page', { url: 'https://example.com/' })
  await waiting()
  assert.equal(releaseApprovalsForFullAccess('another_thread'), 0)
  assert.equal(openApprovalRequestsFor(sender.id).length, 1)

  assert.equal(releaseApprovalsForFullAccess('thread_switch'), 1)
  const result = await outcome
  assert.equal(result.decision, 'approved')
  assert.equal(result.approvalPromptShown, false)
  assert.equal(cards().length, 1, 'nothing is asked again')
  assert.ok(sent.some((entry) => entry.channel === 'v1:tool:approval-withdrawn'))
  assert.deepEqual(recorded, [])
  assert.deepEqual(openApprovalRequestsFor(sender.id), [])
})

test('a request that Full access asks about too keeps waiting for its answer', { timeout: 10_000 }, async () => {
  const { ipc, sender, loop } = fixture('thread_confirm')
  const requestApproval = createRequestApprovalHandler({ ipcMainRef: ipc, recordDecisionFn: () => {} })
  const pending = requestApproval(sender, 'approval_confirm', 'fetch_page', {}, process.cwd(), null, loop, () => {}, {
    threadId: 'thread_confirm', releasedByFullAccess: false,
  })
  assert.equal(releaseApprovalsForFullAccess('thread_confirm'), 0)
  assert.equal(openApprovalRequestsFor(sender.id).length, 1)
  loop.abortController.abort()
  assert.equal((await pending).denyReason, 'cancelled')
})

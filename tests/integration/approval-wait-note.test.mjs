import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { APPROVAL_WAIT_NOTE_MIN_MS, appendApprovalWaitNote } from '../../src/main/chat/approval-wait-note.mjs'

async function resolveFetchWithWait(waitMs, { decision = 'approved', permissionMode = 'ask' } = {}) {
  const realNow = Date.now
  let offset = 0
  Date.now = () => realNow() + offset
  try {
    return await resolveToolApprovalForStep({
      sender: null,
      wid: 1,
      tc: { id: 'call_1', name: 'fetch_page', input: { url: 'https://example.com/', reason: 'check' } },
      toolInput: { url: 'https://example.com/', reason: 'check' },
      toolEventInput: { url: 'https://example.com/' },
      stepId: 'step_1',
      stepSequence: 1,
      stepStartedAt: Date.now(),
      activeThreadId: 'thread_wait',
      activeTurnId: 'turn_wait',
      projectFolder: process.cwd(),
      loop: {},
      settings: { permissionMode, commandSafety: {} },
      send: () => {},
      persistTimelineEvent: () => {},
      requestApprovalFn: async () => { offset += waitMs; return { decision } },
    })
  } finally {
    Date.now = realNow
  }
}

test('a call the user took long to approve tells the model it was waiting, not running', async () => {
  // During a 110 s approval a model reasoned about a "potential hang" and queued a retry.
  const approval = await resolveFetchWithWait(110_000)
  assert.equal(approval.decision, 'approved')
  assert.equal(approval.approvalPromptShown, true)
  assert.ok(approval.approvalWaitMs >= 110_000)
  assert.equal(appendApprovalWaitNote('Fetched 3 KB.', approval),
    "Fetched 3 KB.\n\n(This call waited 110 s for the user to approve it before it ran. The wait was not the tool's run time.)")
})

test('no wait note for a quick answer, a call that ran without a card, or a denial', async () => {
  const quick = await resolveFetchWithWait(APPROVAL_WAIT_NOTE_MIN_MS - 1_000)
  assert.equal(appendApprovalWaitNote('ok', quick), 'ok')

  const unprompted = await resolveFetchWithWait(60_000, { permissionMode: 'full_access' })
  assert.equal(unprompted.approvalPromptShown, false)
  assert.equal(unprompted.approvalWaitMs, 0)
  assert.equal(appendApprovalWaitNote('ok', unprompted), 'ok')

  const denied = await resolveFetchWithWait(60_000, { decision: 'denied' })
  assert.equal(denied.decision, 'denied')
  assert.equal(appendApprovalWaitNote('not approved', denied), 'not approved')

  // Structured results are left as they are.
  const structured = [{ type: 'text', text: 'image' }]
  assert.equal(appendApprovalWaitNote(structured, { decision: 'approved', approvalPromptShown: true, approvalWaitMs: 60_000 }), structured)
})

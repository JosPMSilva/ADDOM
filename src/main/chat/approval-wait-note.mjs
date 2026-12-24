// A call that waited for the user looks, from the model's side, like a slow or hung tool. A
// result that waited long enough to notice says so, so the model does not retry or give up.
export const APPROVAL_WAIT_NOTE_MIN_MS = 10_000

export function appendApprovalWaitNote(result, approval = {}) {
  const waitMs = Number(approval?.approvalWaitMs || 0)
  if (approval?.decision !== 'approved' || approval?.approvalPromptShown !== true || !(waitMs >= APPROVAL_WAIT_NOTE_MIN_MS) || typeof result !== 'string') return result
  return `${result}\n\n(This call waited ${Math.round(waitMs / 1000)} s for the user to approve it before it ran. The wait was not the tool's run time.)`
}

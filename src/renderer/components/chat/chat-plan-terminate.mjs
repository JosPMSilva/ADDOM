// Terminate plan in the side panel. The chat panel stops the running turn first and waits
// for it to settle, so the dying turn cannot record progress on the plan afterwards. Then the plan
// leaves the thread (its files stay on disk), its tab closes, and a short turn tells the agent the
// user cancelled, so it asks the user what to do next.
import { notifyTaskListChanged } from './use-thread-task-list.mjs'

export async function terminatePlanAndAsk(request, { sendMessage, useAppStore, useChatStore } = {}) {
  const threadId = String(request?.threadId || '').trim()
  if (!threadId || typeof sendMessage !== 'function') return false
  let result = null
  try {
    result = await window?.addom?.documents?.terminatePlan?.({ projectRoot: request.projectRoot, threadId })
  } catch {
    result = null
  }
  // The drop cleared the plan's open list on disk; the task dock reads again now, not at the next turn.
  notifyTaskListChanged(threadId)
  const appState = useAppStore?.getState?.()
  for (const view of appState?.chatCompanionViews || []) {
    if (view?.sourceKind === 'managed_plan' && view.threadId === threadId) appState.closeChatCompanionView?.(view.key)
  }
  useChatStore?.getState?.().setPendingPlanDirection?.(null, { threadId })
  const note = String(result?.note || 'The user cancelled the plan from the side panel and stopped the turn. Ask the user what to do next.')
  return sendMessage(note, useChatStore?.getState?.().chatMode || 'execute', {
    echoUser: false,
    currentUserMessage: '',
    turnOptions: { timelineAction: 'terminate_plan' },
  })
}

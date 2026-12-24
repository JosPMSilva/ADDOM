function openManagedPlanForActiveThread({ useAppStore, projectRoot, threadId, planId } = {}) {
  const appState = useAppStore?.getState?.()
  if (String(appState?.activeThreadId || '').trim() !== String(threadId || '').trim()) return
  void appState?.openDocumentCompanion?.({
    sourceKind: 'managed_plan', projectRoot, threadId, planId, background: true,
  })
}

export function handlePlanDocumentReady(payload = {}, { useChatStore, useAppStore } = {}) {
  const planId = String(payload.planId || '').trim()
  const projectRoot = String(payload.projectRoot || '').trim()
  const threadId = String(payload.threadId || '').trim()
  if (!planId || !projectRoot || !threadId) return
  useChatStore.getState().setPendingPlanDirection?.(payload.plan?.direction ? payload.plan : null, { threadId })
  openManagedPlanForActiveThread({ useAppStore, projectRoot, threadId, planId })
}

export function handlePlanLifecycleEvent(payload = {}, { useChatStore, useAppStore } = {}) {
  const plan = payload.plan && typeof payload.plan === 'object' ? payload.plan : null
  const threadId = String(payload.threadId || plan?.threadId || '').trim()
  if (!plan || !threadId) return
  if (plan.lifecycle === 'awaiting_decision' || plan.lifecycle === 'drafting' || plan.lifecycle === 'ready_for_review') {
    useChatStore.getState().setPendingPlanDirection?.(plan, { threadId })
  } else {
    useChatStore.getState().setPendingPlanDirection?.(null, { threadId })
  }
  // A dropped plan leaves the side panel; a replaced plan's event carries its replacement instead.
  if (plan.lifecycle === 'superseded') {
    const appState = useAppStore?.getState?.()
    for (const view of appState?.chatCompanionViews || []) {
      if (view?.sourceKind === 'managed_plan' && view.threadId === threadId && view.planId === plan.planId) appState.closeChatCompanionView?.(view.key)
    }
    return
  }
  if (plan.document && (plan.lifecycle === 'ready_for_review' || plan.lifecycle === 'revising')) {
    const projectRoot = String(payload.projectRoot || plan.project || '').trim()
    if (projectRoot) {
      openManagedPlanForActiveThread({ useAppStore, projectRoot, threadId, planId: plan.planId })
    }
  }
}

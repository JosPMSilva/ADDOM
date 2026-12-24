// When the plan view reads its plan again: after a lifecycle change of this plan, after a new revision of it
// is written, and after each task_list_write in its thread. A written revision arrives on its own channel
// (plan_document_ready), not as a lifecycle event; without it the view kept the revision it opened with and
// its actions sent that stale revision. In Execute the approved plan's progress is recorded through the task
// list, which emits no plan event, so without the last the progress card kept its opening count.
export function subscribeManagedPlanReads(chatApi, { threadId = '', planId = '' } = {}, reload = () => {}) {
  const forThisPlan = (payload = {}) => payload.threadId === threadId && payload.planId === planId
  const unsubscribers = [
    typeof chatApi?.onPlanLifecycleEvent === 'function'
      ? chatApi.onPlanLifecycleEvent((payload = {}) => { if (forThisPlan(payload)) reload() })
      : null,
    typeof chatApi?.onPlanDocumentReady === 'function'
      ? chatApi.onPlanDocumentReady((payload = {}) => { if (forThisPlan(payload)) reload() })
      : null,
    typeof chatApi?.onToolResult === 'function'
      ? chatApi.onToolResult((payload = {}) => {
        if (String(payload?.toolName || '') === 'task_list_write' && String(payload?.threadId || '') === threadId) reload()
      })
      : null,
  ]
  return () => {
    for (const unsubscribe of unsubscribers) if (typeof unsubscribe === 'function') unsubscribe()
  }
}

export function isSameManagedPlanSnapshot(current, next) {
  if (current === next) return true
  if (!current || !next || typeof current !== 'object' || typeof next !== 'object') return false
  // The top-level revision is what every plan action sends as its expected revision.
  if (current.ok !== next.ok || current.error !== next.error || current.lifecycle !== next.lifecycle
    || current.revision !== next.revision) return false
  const curDoc = current.document || null
  const nextDoc = next.document || null
  if (Boolean(curDoc) !== Boolean(nextDoc)) return false
  if (curDoc && nextDoc) {
    if (
      curDoc.content !== nextDoc.content
      || curDoc.revision !== nextDoc.revision
      || curDoc.projectCopyPath !== nextDoc.projectCopyPath
      || curDoc.projectCopyBehind !== nextDoc.projectCopyBehind
    ) {
      return false
    }
  }
  const curReview = current.review || null
  const nextReview = next.review || null
  if (
    curReview?.status !== nextReview?.status
    || curReview?.submission?.status !== nextReview?.submission?.status
    || curReview?.submission?.error !== nextReview?.submission?.error
    || JSON.stringify(curReview?.changes || null) !== JSON.stringify(nextReview?.changes || null)
  ) {
    return false
  }
  return JSON.stringify(current.taskList || null) === JSON.stringify(next.taskList || null)
}

export function managedPlanReadKey(view = null) {
  if (view?.sourceKind !== 'managed_plan') return ''
  return [view.projectRoot, view.threadId, view.planId].join('\n')
}

export async function fetchCompanionDocumentSnapshot(view = {}, { readEvidence, shareRead } = {}) {
  if (view?.sourceKind === 'managed_plan') {
    const documentsApi = window?.addom?.documents
    const identity = { projectRoot: view.projectRoot, threadId: view.threadId, planId: view.planId }
    const result = typeof documentsApi?.readManagedPlan === 'function'
      ? await shareRead('managed-plan', managedPlanReadKey(view), () => documentsApi.readManagedPlan(identity))
      : null
    return result || { ok: false, error: 'plan_document_unavailable' }
  }
  if (view?.sourceKind === 'evidence') {
    const result = await readEvidence(window?.addom?.file, view.filePath)
    return result.ok
      ? { ok: true, projectId: view.projectId, filePath: view.filePath, name: view.sourceFilePath, content: result.content }
      : { ok: false, error: 'document_unavailable' }
  }
  const readDocument = window?.addom?.documents?.read
  if (typeof readDocument !== 'function') return { ok: false, error: 'document_bridge_unavailable' }
  return readDocument(view.projectId, view.filePath)
}

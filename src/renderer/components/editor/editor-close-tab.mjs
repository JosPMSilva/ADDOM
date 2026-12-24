// Answers to the "File changed on disk" question. The file was not saved, but nothing failed.
export const SAVE_CONFLICT_ANSWERS = ['save_cancelled', 'reloaded_from_disk', 'compare_opened']

export async function closeEditorTabWithDecision({
  tabId,
  tab,
  closeTab,
  choose,
  save,
  alert,
  isCurrent = () => true,
  isDirty = () => false,
}) {
  if (!tab) return { ok: false, reason: 'tab_not_found' }
  const closeResult = closeTab(tabId)
  if (closeResult?.ok || closeResult?.reason !== 'dirty_tab') return closeResult
  const choice = await choose(tab.filePath || tab.label)
  if (!['save', 'discard'].includes(choice) || !isCurrent()) return { ok: false, reason: 'close_cancelled', tabId }
  if (choice === 'save') {
    const result = await save(tabId)
    if (!result?.ok) {
      if (!result?.alerted && !SAVE_CONFLICT_ANSWERS.includes(result?.reason)) await alert(result)
      return result
    }
    if (isDirty()) return { ok: false, reason: 'close_cancelled', tabId }
  }
  if (!isCurrent()) return { ok: false, reason: 'close_cancelled', tabId }
  return closeTab(tabId, { force: true })
}

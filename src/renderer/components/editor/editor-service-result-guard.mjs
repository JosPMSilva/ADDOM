import { normalizeFsPath } from './editor-panel-state-helpers.mjs'

// Format and Fix-all run on a copy of the buffer. Their result may only replace the buffer when it still is
// the text that was sent, in the same tab, model and project, and no newer request has started.

const latestRequestByTab = new Map()
let requestCounter = 0

export function beginServiceRequest(tab, projectFolder) {
  if (!tab?.id) return null
  const sequence = ++requestCounter
  latestRequestByTab.set(tab.id, sequence)
  return {
    sequence,
    tabId: tab.id,
    modelUri: tab.modelUri,
    projectFolder: normalizeFsPath(projectFolder),
    content: tab.content,
  }
}

export function shouldApplyServiceResult(request, currentTab, currentProjectFolder) {
  if (!request || !currentTab) return { apply: false, reason: 'tab_closed' }
  if (latestRequestByTab.get(request.tabId) !== request.sequence) return { apply: false, reason: 'superseded' }
  if (request.projectFolder !== normalizeFsPath(currentProjectFolder)) return { apply: false, reason: 'project_changed' }
  if (currentTab.id !== request.tabId || currentTab.modelUri !== request.modelUri) return { apply: false, reason: 'tab_replaced' }
  if (currentTab.content !== request.content) return { apply: false, reason: 'buffer_changed' }
  return { apply: true, reason: '' }
}

export function finishServiceRequest(request) {
  if (request && latestRequestByTab.get(request.tabId) === request.sequence) latestRequestByTab.delete(request.tabId)
}

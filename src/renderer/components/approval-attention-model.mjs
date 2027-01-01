import { automationCallTitle } from './tool-approval-decision-title.mjs'

const MAX_SUMMARY_CHARS = 90

// The title-bar list and the toast share the top-right corner; the list announces when it opens
// so the toast can step aside instead of overlapping it.
export const APPROVAL_LIST_TOGGLE_EVENT = 'addom:approval-list-toggle'

function clip(value = '', max = MAX_SUMMARY_CHARS) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function fallbackTranslate(_key, options = {}) {
  return String(options?.defaultValue || '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, name) => (
    options?.[name] == null ? '' : String(options[name])
  ))
}

/** The user is in another window, or this one is hidden. */
export function windowNeedsAttention() {
  try {
    return document.hidden === true || document.hasFocus?.() === false
  } catch {
    return false
  }
}

export function listPendingApprovals(pendingByThreadId = {}) {
  const source = pendingByThreadId && typeof pendingByThreadId === 'object' ? pendingByThreadId : {}
  const rows = []
  for (const [threadId, approvals] of Object.entries(source)) {
    for (const approval of Array.isArray(approvals) ? approvals : []) {
      const approvalId = String(approval?.approvalId || '').trim()
      if (!approvalId) continue
      rows.push({ ...approval, approvalId, threadId: String(approval?.threadId || threadId || '').trim() })
    }
  }
  // Earliest deadline first, so the list reads in the order the requests arrived.
  return rows.sort((left, right) => (Number(left.expiresAt) || 0) - (Number(right.expiresAt) || 0))
}

/** An approval is in front of the user when its thread is open in the chat panel. */
export function isApprovalVisible(approval, { activeThreadId = '', activePanel = 'chat' } = {}) {
  return String(activePanel || 'chat') === 'chat'
    && String(approval?.threadId || '').trim() === String(activeThreadId || '').trim()
}

/**
 * The approval to offer next once the user has dealt with the one in front of them: the earliest
 * still waiting in another thread, or null while one in view is still waiting or nothing was
 * answered in view. `pending` is listPendingApprovals' order.
 */
export function resolveNextApprovalAfterAnswer({ previousVisibleIds = [], pending = [], view = {} } = {}) {
  const pendingIds = new Set(pending.map((approval) => approval.approvalId))
  const answeredInView = previousVisibleIds.some((id) => !pendingIds.has(id))
  if (!answeredInView || pending.some((approval) => isApprovalVisible(approval, view))) return null
  return pending[0] || null
}

// The command a command approval runs, clipped, or '' for any other approval.
export function pendingApprovalCommand(pending = {}) {
  const toolName = String(pending?.toolName || '').trim().toLowerCase()
  if (toolName !== 'run_command' && toolName !== 'local_shell') return ''
  const input = pending?.toolInput && typeof pending.toolInput === 'object' ? pending.toolInput : {}
  return clip(input.command ?? input.cmd ?? '')
}

export function summarizePendingApproval(pending = {}, t = fallbackTranslate) {
  const input = pending?.toolInput && typeof pending.toolInput === 'object' ? pending.toolInput : {}
  const command = pendingApprovalCommand(pending)
  if (command) return t('core:approvalAttention.runCommand', { defaultValue: 'Run: {{command}}', command })
  // The tool's internal label ("Browser Action") is not for people; the card's own title is.
  if (String(pending?.toolName || '').trim().toLowerCase() === 'browser_action') {
    return t('core:toolApprovalOverlay.intent.useBrowser', { defaultValue: 'Use browser' })
  }
  const automation = automationCallTitle(pending?.policy, t)
  if (automation) return automation
  const filePath = clip(input.path ?? input.file_path ?? '')
  if (filePath) return t('core:approvalAttention.useFile', { defaultValue: 'Use {{path}}', path: filePath })
  const label = clip(pending?.meta?.label || pending?.toolName || '')
  return label
    ? t('core:approvalAttention.useTool', { defaultValue: 'Use {{tool}}', tool: label })
    : t('core:approvalAttention.useGenericTool', { defaultValue: 'Use a tool' })
}

// The open project's threads are listed in the store; a thread of another project is named by the
// title its approval request carries.
export function resolveApprovalThreadTitle(threads = [], approval = {}, t = fallbackTranslate) {
  const id = String(approval?.threadId || '').trim()
  const row = (Array.isArray(threads) ? threads : []).find((thread) => String(thread?.id || '').trim() === id)
  // Titles are often a first prompt ending in punctuation; drop it so "Title.: action" cannot occur.
  const title = clip(row?.title || approval?.threadTitle || '', 60).replace(/[.:;,!?…\s]+$/u, '')
  return title || t('core:approvalAttention.otherThread', { defaultValue: 'Another thread' })
}

/** Where Review goes: the approval's thread, in its own project when the request names one. */
export function resolveApprovalThreadTarget(approval = {}) {
  const threadId = String(approval?.threadId || '').trim()
  if (!threadId) return null
  return { projectId: String(approval?.threadProjectId || '').trim(), threadId }
}

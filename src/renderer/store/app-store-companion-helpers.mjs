import {
  DEFAULT_CHAT_COMPANION_WIDTH,
  clampChatCompanionSplitRatio,
  clampChatCompanionWidth,
  createDocumentCompanionView,
  openChatCompanionView,
  restoreThreadCompanionFocus,
  switchChatCompanionThread,
} from '../components/chat/chat-companion-state.mjs'
import {
  readAbsoluteEvidenceFile,
  resolveAbsoluteEvidenceFileReference,
} from '../components/chat/evidence-file-navigation.mjs'
import { shareThreadRead } from '../components/chat/thread-read-share.mjs'
import { boundThreadMap } from './thread-map-bounds.mjs'

// Threads whose side-panel views (browser, plans) are kept parked for their return.
export const CHAT_COMPANION_PARKED_LIMIT = 12
// One width for every tab.
const CHAT_COMPANION_WIDTH_STORAGE_KEY = 'addom.chatCompanion.width'
const CHAT_COMPANION_SPLIT_RATIO_STORAGE_KEY = 'addom.chatCompanion.areaRatio.v1'

export function readStoredChatCompanionWidth() {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_CHAT_COMPANION_WIDTH
  try {
    const stored = window.localStorage.getItem(CHAT_COMPANION_WIDTH_STORAGE_KEY)
    return stored === null ? DEFAULT_CHAT_COMPANION_WIDTH : clampChatCompanionWidth(stored, window.innerWidth)
  } catch {
    return DEFAULT_CHAT_COMPANION_WIDTH
  }
}

export function persistChatCompanionWidth(value) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(CHAT_COMPANION_WIDTH_STORAGE_KEY, String(value))
  } catch {
    // Local persistence is best-effort; the in-memory width remains authoritative for this session.
  }
}

export function readStoredChatCompanionSplitRatio() {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    return clampChatCompanionSplitRatio(window.localStorage.getItem(CHAT_COMPANION_SPLIT_RATIO_STORAGE_KEY))
  } catch {
    return null
  }
}

export function persistChatCompanionSplitRatio(value) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    if (value === null) window.localStorage.removeItem(CHAT_COMPANION_SPLIT_RATIO_STORAGE_KEY)
    else window.localStorage.setItem(CHAT_COMPANION_SPLIT_RATIO_STORAGE_KEY, String(value))
  } catch {
    // Best-effort, like the panel width.
  }
}

export function switchThreadCompanionDock(state, dock, nextThreadId) {
  const leaving = String(state.activeThreadId || '').trim()
  const arriving = String(nextThreadId || '').trim()
  let focusByThread = state.chatCompanionFocusByThread
  if (leaving && leaving !== arriving && state.activeChatCompanion) {
    focusByThread = boundThreadMap(
      { ...focusByThread, [leaving]: { activeKey: state.activeChatCompanion, areaKeys: { ...state.chatCompanionAreaKeys } } },
      leaving,
      CHAT_COMPANION_PARKED_LIMIT,
    )
  }
  const returning = arriving ? state.chatCompanionParkedByThread?.[arriving] : null
  const switched = switchChatCompanionThread(dock, { from: leaving, to: arriving, parked: state.chatCompanionParkedByThread })
  const restoredDock = restoreThreadCompanionFocus(switched.dock, arriving ? focusByThread?.[arriving] : null, {
    returningKeys: Array.isArray(returning?.shown) ? returning.shown : [],
    preserveActiveKey: Boolean(returning?.activeKey),
  })
  return {
    dock: restoredDock,
    parked: boundThreadMap(switched.parked, leaving, CHAT_COMPANION_PARKED_LIMIT),
    focusByThread,
  }
}

export async function openDocumentCompanionInStore(payload = {}, { set, readDock, writeDock } = {}) {
  if (String(payload?.sourceKind || '').trim().toLowerCase() === 'managed_plan') {
    const projectRoot = String(payload?.projectRoot || '').trim()
    const threadId = String(payload?.threadId || '').trim()
    const planId = String(payload?.planId || '').trim()
    if (!projectRoot || !threadId || !planId) return { ok: false, error: 'missing_plan_document_identity' }
    let result
    try {
      const readManagedPlan = window?.addom?.documents?.readManagedPlan
      result = typeof readManagedPlan === 'function'
        ? await shareThreadRead(
          'managed-plan',
          [projectRoot, threadId, planId].join('\n'),
          () => readManagedPlan({ projectRoot, threadId, planId }),
        )
        : null
    } catch {
      result = { ok: false, error: 'plan_document_unavailable' }
    }
    if (result?.ok !== true) return result || { ok: false, error: 'plan_document_unavailable' }
    const view = createDocumentCompanionView({
      sourceKind: 'managed_plan', projectRoot, threadId, planId, initialDocument: result,
    })
    // A plan that opens by itself waits in the side panel; it never leaves the screen the user is on.
    set((state) => ({
      ...(payload?.background === true ? {} : { activePanel: 'chat' }),
      ...writeDock(openChatCompanionView(readDock(state), view)),
    }))
    return result
  }
  const evidenceTarget = resolveAbsoluteEvidenceFileReference(payload?.evidenceFilePath)
  const isEvidence = evidenceTarget.ok === true
  const projectId = String(payload?.projectId || (isEvidence ? 'evidence' : '')).trim()
  const filePath = String(isEvidence ? evidenceTarget.absolutePath : payload?.filePath || '').trim().replace(/\\/g, '/')
  if (!projectId || !filePath) return { ok: false, error: 'missing_document_identity' }
  let result
  if (isEvidence) {
    const readResult = await readAbsoluteEvidenceFile(window?.addom?.file, evidenceTarget.absolutePath)
    result = readResult.ok
      ? {
          ok: true,
          projectId,
          filePath: evidenceTarget.absolutePath,
          name: evidenceTarget.filePath,
          content: readResult.content,
        }
      : {
          ok: false,
          error: String(readResult.error || '').toLowerCase().includes('not found')
            ? 'document_not_found'
            : 'document_unavailable',
          projectId,
          filePath: evidenceTarget.absolutePath,
        }
  } else {
    const readDocument = window?.addom?.documents?.read
    if (typeof readDocument !== 'function') return { ok: false, error: 'document_bridge_unavailable' }
    try {
      result = await readDocument(projectId, filePath)
    } catch {
      result = { ok: false, error: 'document_unavailable', projectId, filePath }
    }
  }
  const safeErrors = new Set(['document_not_found', 'document_unavailable', 'document_too_large'])
  if (result?.ok !== true && !safeErrors.has(String(result?.error || ''))) return result
  const view = createDocumentCompanionView({
    projectId,
    filePath: String(result?.filePath || filePath),
    sourceKind: isEvidence ? 'evidence' : 'project',
    sourceRoot: isEvidence ? evidenceTarget.directoryPath : '',
    sourceFilePath: isEvidence ? evidenceTarget.filePath : '',
    originSelector: payload?.originSelector,
    originViewKey: payload?.originViewKey,
    initialDocument: result,
  })
  set((state) => ({
    activePanel: 'chat',
    ...writeDock(openChatCompanionView(readDock(state), view)),
  }))
  return result
}

import { useEffect, useMemo, useState } from 'react'
import useAppStore, { requestAppConfirm } from '../../store/useAppStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import useChatStore from '../../store/useChatStore.js'
import { buildLiveTurnFileChangeState } from './turn-file-changes.mjs'
import {
  buildTurnUndoRequest,
  deriveRowSyncStatus,
  isCreatedFileChange,
  isDeletableCreatedFileChange,
  isRenamedFileChange,
  isUndoableFileChange,
  liveRowStateMapEqual,
  mapLatestRevisionRows,
  rowKeyFromEntry,
  rowSignature,
} from './turn-file-changes-card-helpers.mjs'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'

function latestFilePathMapEqual(left = {}, right = {}) {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    const leftValue = left[key] && typeof left[key] === 'object' ? left[key] : {}
    const rightValue = right[key] && typeof right[key] === 'object' ? right[key] : {}
    if (String(leftValue.latestId || '') !== String(rightValue.latestId || '')) return false
    if (Number(leftValue.latestRev || 0) !== Number(rightValue.latestRev || 0)) return false
    if (String(leftValue.latestSource || '') !== String(rightValue.latestSource || '')) return false
    if (String(leftValue.latestNote || '') !== String(rightValue.latestNote || '')) return false
    if (String(leftValue.latestPrevRevId || '') !== String(rightValue.latestPrevRevId || '')) return false
    if (Number(leftValue.latestContentLength || 0) !== Number(rightValue.latestContentLength || 0)) return false
    if (Number(leftValue.latestAt || 0) !== Number(rightValue.latestAt || 0)) return false
    if (Boolean(leftValue.diskChanged) !== Boolean(rightValue.diskChanged)) return false
    if ((leftValue.laterRevisions?.length || 0) !== (rightValue.laterRevisions?.length || 0)) return false
  }
  return true
}

function uniqueFilePaths(rows = []) {
  return Array.from(new Set(rows.map((row) => String(row?.fileChange?.filePath || '').trim()).filter(Boolean)))
}

function setMember(setter, key, busy) {
  const id = String(key || '')
  if (!id) return
  setter((prev) => {
    const next = new Set(prev)
    if (busy) next.add(id)
    else next.delete(id)
    return next
  })
}

// What a bulk undo or delete did, in whole sentences: the files it handled, then the ones it left
// (changed since) or could not handle, each said only when there are any.
function bulkSummaryText(t, created, summary = {}) {
  const count = (value) => Number(value || 0) || 0
  const conflicts = count(summary.conflicts)
  const failed = count(summary.failed)
  return [
    created
      ? t('core:chat.fileChanges.feedback.deleteAllSummary', { defaultValue: '{count, plural, one {Deleted # file.} other {Deleted # files.}}', count: count(summary.success) })
      : t('core:chat.fileChanges.feedback.undoAllSummary', { defaultValue: '{count, plural, one {Undid changes to # file.} other {Undid changes to # files.}}', count: count(summary.success) }),
    conflicts ? t('core:chat.fileChanges.feedback.bulkConflicts', { defaultValue: '{count, plural, one {# file changed since and was left as it is.} other {# files changed since and were left as they are.}}', count: conflicts }) : '',
    failed ? t('core:chat.fileChanges.feedback.bulkFailed', { defaultValue: '{count, plural, one {# file could not be changed.} other {# files could not be changed.}}', count: failed }) : '',
  ].filter(Boolean).join(' ')
}

const LATEST_REVISIONS_CACHE_LIMIT = 16
const latestRevisionsCache = new Map()

function readCachedLatestRevisions(cacheKey = '') {
  if (!cacheKey || !latestRevisionsCache.has(cacheKey)) return null
  const entry = latestRevisionsCache.get(cacheKey)
  latestRevisionsCache.delete(cacheKey)
  latestRevisionsCache.set(cacheKey, entry)
  return entry
}

function writeCachedLatestRevisions(cacheKey = '', value = {}) {
  if (!cacheKey) return
  latestRevisionsCache.delete(cacheKey)
  latestRevisionsCache.set(cacheKey, value)
  while (latestRevisionsCache.size > LATEST_REVISIONS_CACHE_LIMIT) {
    latestRevisionsCache.delete(latestRevisionsCache.keys().next().value)
  }
}

function invalidateLatestRevisionsForProject(projectFolder = '') {
  const prefix = `${projectFolder}\n`
  for (const key of Array.from(latestRevisionsCache.keys())) {
    if (key.startsWith(prefix)) latestRevisionsCache.delete(key)
  }
}

/**
 * What the Changes panel can do with a set of file-change rows: whether each row is still the
 * file's current version, undo and delete (one file or every eligible one), open, and copy.
 * Rows may come from several turns; each row carries its own `turnId` and `turnState`.
 */
export function useFileChangesController({ rows = [], projectFolder = '', liveTurnId = '', t, enabled = true }) {
  const setActivePanel = useAppStore((s) => s.setActivePanel)
  const openDocumentCompanion = useAppStore((s) => s.openDocumentCompanion)
  const openFile = useEditorStore((s) => s.openFile)
  const pushToolActivity = useChatStore((s) => s.pushToolActivity)
  const rowsDigest = useMemo(() => rows.map((row) => rowSignature(row)).join('||'), [rows])
  const latestCacheKey = projectFolder && rowsDigest ? `${projectFolder}\n${rowsDigest}` : ''

  const [feedback, setFeedback] = useState('')
  const [latestState, setLatestState] = useState(() => ({
    key: latestCacheKey,
    data: readCachedLatestRevisions(latestCacheKey) || {},
  }))
  const latestByFilePath = latestState.key === latestCacheKey
    ? latestState.data
    : (readCachedLatestRevisions(latestCacheKey) || {})
  const setLatestByFilePath = (updater) => {
    setLatestState((prev) => {
      const current = prev.key === latestCacheKey ? prev.data : (readCachedLatestRevisions(latestCacheKey) || {})
      const next = typeof updater === 'function' ? updater(current) : updater
      if (prev.key === latestCacheKey && next === prev.data) return prev
      return { key: latestCacheKey, data: next }
    })
  }
  const [checkingLatest, setCheckingLatest] = useState(false)
  const [bulkBusy, setBulkBusy] = useState('')
  const [undoingKeys, setUndoingKeys] = useState(() => new Set())
  const [deletingKeys, setDeletingKeys] = useState(() => new Set())
  const [liveRowStateByKey, setLiveRowStateByKey] = useState({})

  const liveRows = useMemo(
    () => (liveTurnId ? rows.filter((row) => row?.turnId === liveTurnId) : []),
    [liveTurnId, rows],
  )
  useEffect(() => {
    setLiveRowStateByKey((prev) => {
      const next = buildLiveTurnFileChangeState(liveRows, {
        isLiveTurn: liveRows.length > 0,
        previousByKey: prev,
        prefetchedByRevision: {},
        now: Date.now(),
      })
      return liveRowStateMapEqual(prev, next) ? prev : next
    })
  }, [liveRows])

  const readLatest = async () => {
    const paths = uniqueFilePaths(rows)
    if (!projectFolder || paths.length === 0) {
      setLatestByFilePath((prev) => (Object.keys(prev).length > 0 ? {} : prev))
      return
    }
    const response = await window.addom.artifacts.getLatestForFiles(projectFolder, paths)
    const next = mapLatestRevisionRows(response?.rows)
    writeCachedLatestRevisions(latestCacheKey, next)
    setLatestByFilePath((prev) => (latestFilePathMapEqual(prev, next) ? prev : next))
  }

  useEffect(() => {
    let cancelled = false
    const paths = uniqueFilePaths(rows)
    if (!projectFolder || paths.length === 0) {
      setLatestByFilePath((prev) => (Object.keys(prev).length > 0 ? {} : prev))
      return undefined
    }
    const cached = readCachedLatestRevisions(latestCacheKey)
    if (cached) {
      setLatestByFilePath((prev) => (latestFilePathMapEqual(prev, cached) ? prev : cached))
    }
    if (!enabled) return undefined
    if (!cached) setCheckingLatest(true)
    window.addom.artifacts.getLatestForFiles(projectFolder, paths)
      .then((response) => {
        if (cancelled) return
        const next = mapLatestRevisionRows(response?.rows)
        writeCachedLatestRevisions(latestCacheKey, next)
        setLatestByFilePath((prev) => (latestFilePathMapEqual(prev, next) ? prev : next))
      })
      .catch(() => {
        if (!cancelled && !cached) setLatestByFilePath((prev) => (Object.keys(prev).length > 0 ? {} : prev))
      })
      .finally(() => {
        if (!cancelled) setCheckingLatest(false)
      })
    return () => { cancelled = true }
  }, [enabled, latestCacheKey, projectFolder, rowsDigest]) // eslint-disable-line react-hooks/exhaustive-deps

  // A save in the editor or a restore in Artifacts changes what "current" means for these rows.
  useEffect(() => {
    const paths = uniqueFilePaths(rows)
    if (!projectFolder || paths.length === 0) return undefined
    if (typeof window === 'undefined' || !window.addom?.artifacts?.onUpdated) return undefined
    const tracked = new Set(paths)
    let cancelled = false
    const unsubscribe = window.addom.artifacts.onUpdated((payload = {}) => {
      const changedPath = String(payload?.filePath || '').trim()
      if (changedPath && !tracked.has(changedPath)) return
      invalidateLatestRevisionsForProject(projectFolder)
      if (!enabled) return
      window.addom.artifacts.getLatestForFiles(projectFolder, paths)
        .then((response) => {
          if (cancelled) return
          const next = mapLatestRevisionRows(response?.rows)
          writeCachedLatestRevisions(latestCacheKey, next)
          setLatestByFilePath((prev) => (latestFilePathMapEqual(prev, next) ? prev : next))
        })
        .catch(() => {})
    })
    return () => {
      cancelled = true
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [enabled, latestCacheKey, projectFolder, rowsDigest]) // eslint-disable-line react-hooks/exhaustive-deps

  const refreshLatest = async () => {
    setCheckingLatest(true)
    try { await readLatest() } catch { /* non-fatal */ } finally { setCheckingLatest(false) }
  }

  const isLiveRow = (row) => {
    const key = rowKeyFromEntry(row)
    return Boolean(key && liveRowStateByKey[key]?.isLive)
  }

  const syncStatusOf = (row) => {
    const filePath = String(row?.fileChange?.filePath || '').trim()
    if (!filePath) return { kind: 'untracked', label: '', toneClass: '' }
    return deriveRowSyncStatus(row, latestByFilePath[filePath] || null, { turnState: row?.turnState || '' })
  }

  /** What the row offers: undo for an edit, delete for a created file, each only while it is current. */
  const rowActionState = (row) => {
    const key = String(row?.key || '')
    const status = syncStatusOf(row)
    const actionable = status.kind === 'active'
    const deleteReady = isDeletableCreatedFileChange(row)
    const undoReady = isUndoableFileChange(row)
    const busy = undoingKeys.has(key) || deletingKeys.has(key) || Boolean(bulkBusy)
    const settled = !(checkingLatest && !isLiveRow(row))
    const reason = status.kind === 'conflict' || (!actionable && status.kind !== 'untracked')
      ? (status.title || t('core:chat.fileChanges.reason.changedSinceTurn', { defaultValue: 'Changed since this turn' }))
      : isRenamedFileChange(row)
        ? t('core:chat.fileChanges.reason.renameNotUndoable', { defaultValue: "Renames can't be undone here" })
        : (!undoReady && !deleteReady ? t('core:chat.fileChanges.reason.missingRevisionMetadata', { defaultValue: 'Missing revision metadata' }) : '')
    return {
      status,
      kind: deleteReady ? 'delete' : 'undo',
      enabled: Boolean(projectFolder) && actionable && settled && !busy && (deleteReady || undoReady),
      busy: undoingKeys.has(key) || deletingKeys.has(key),
      reason,
    }
  }

  const logActivity = (row, label) => pushToolActivity({
    type: 'info',
    turnId: String(row?.turnId || ''),
    eventKind: 'manual_revert',
    label,
  })

  const openInEditor = async (row) => {
    const filePath = String(row?.fileChange?.filePath || '').trim()
    if (!projectFolder || !filePath) return
    setActivePanel('editor')
    await openFile(projectFolder, filePath, { source: 'chat_file_changes' })
  }

  const openDocument = async (target) => {
    if (target) await openDocumentCompanion(target)
  }

  const openArtifacts = () => setActivePanel('artifacts')

  const copyPath = async (filePath = '') => {
    const value = String(filePath || '').trim()
    if (!value) return
    try {
      if (!(await writeClipboardText(value))) {
        setFeedback(t('core:chat.fileChanges.feedback.clipboardUnavailable', { defaultValue: 'Clipboard is unavailable in this environment.' }))
        return
      }
      setFeedback(t('core:chat.fileChanges.feedback.copiedPath', { defaultValue: 'Copied path: {{path}}', path: value }))
    } catch {
      setFeedback(t('core:chat.fileChanges.feedback.copyFailed', { defaultValue: 'Failed to copy file path.' }))
    }
  }

  const revertOne = async (row) => {
    if (!projectFolder) return
    const created = isDeletableCreatedFileChange(row)
    if (!created && !isUndoableFileChange(row)) {
      setFeedback(t('core:chat.fileChanges.feedback.undoUnavailable', { defaultValue: 'Undo unavailable for this entry (missing revision metadata).' }))
      return
    }
    const filePath = String(row?.fileChange?.filePath || '').trim()
    if (!filePath) return
    const ok = await requestAppConfirm(created
      ? {
          title: t('core:chat.fileChanges.dialogs.deleteOne.title', { defaultValue: 'Delete this file?' }),
          message: t('core:chat.fileChanges.dialogs.deleteOne.message', { defaultValue: '{{path}} was created by the assistant. Deleting it removes it from disk.', path: filePath }),
          confirmLabel: t('core:chat.fileChanges.dialogs.deleteOne.confirm', { defaultValue: 'Delete' }),
          cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
          tone: 'danger',
        }
      : {
          title: t('core:chat.fileChanges.dialogs.undoOne.title', { defaultValue: 'Undo this change?' }),
          message: t('core:chat.fileChanges.dialogs.undoOne.message', { defaultValue: '{{path}} goes back to its earlier version.', path: filePath }),
          confirmLabel: t('core:chat.fileChanges.dialogs.undoOne.confirm', { defaultValue: 'Undo' }),
          cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
          tone: 'warning',
        })
    if (!ok) return
    const key = row?.key
    const setter = created ? setDeletingKeys : setUndoingKeys
    setMember(setter, key, true)
    setFeedback('')
    const failedText = created
      ? t('core:chat.fileChanges.feedback.deleteFailed', { defaultValue: 'Delete failed.' })
      : t('core:chat.fileChanges.feedback.undoFailed', { defaultValue: 'Undo failed.' })
    try {
      const result = await window.addom.artifacts.undoFileChange(projectFolder, buildTurnUndoRequest(row))
      if (result?.ok) {
        setFeedback(created
          ? t('core:chat.fileChanges.feedback.deleteSucceeded', { defaultValue: 'Deleted created file {{path}}.', path: filePath })
          : t('core:chat.fileChanges.feedback.undoSucceeded', { defaultValue: 'Undid {{path}}.', path: filePath }))
        logActivity(row, created
          ? t('core:chat.fileChanges.activity.deleteOne', { defaultValue: 'Deleted created file: {{path}}', path: filePath })
          : t('core:chat.fileChanges.activity.undoOne', { defaultValue: 'Undid file change: {{path}}', path: filePath }))
      } else if (result?.conflict) {
        setFeedback(t('core:chat.fileChanges.feedback.conflict', { defaultValue: '{{path}}: changed since this turn.', path: filePath }))
      } else {
        setFeedback(t('core:chat.fileChanges.feedback.actionFailed', { defaultValue: '{{path}}: {{message}}', path: filePath, message: String(result?.error || failedText) }))
      }
    } catch (error) {
      setFeedback(t('core:chat.fileChanges.feedback.actionFailed', { defaultValue: '{{path}}: {{message}}', path: filePath, message: String(error?.message || failedText) }))
    } finally {
      setMember(setter, key, false)
      await refreshLatest()
    }
  }

  // Bulk actions take only rows that are still current, so a file a later turn changed again is left alone.
  const undoableRows = rows.filter((row) => !isCreatedFileChange(row) && isUndoableFileChange(row) && syncStatusOf(row).kind === 'active')
  const deletableRows = rows.filter((row) => isDeletableCreatedFileChange(row) && syncStatusOf(row).kind === 'active')

  const revertAll = async (mode = 'undo') => {
    if (!projectFolder || bulkBusy) return
    const created = mode === 'delete'
    const eligible = created ? deletableRows : undoableRows
    if (eligible.length === 0) return
    const ok = await requestAppConfirm(created
      ? {
          title: t('core:chat.fileChanges.dialogs.deleteAll.title', { defaultValue: 'Delete the created files?' }),
          message: t('core:chat.fileChanges.dialogs.deleteAll.message', { defaultValue: '{count, plural, one {# file created by the assistant is removed from disk.} other {# files created by the assistant are removed from disk.}}', count: eligible.length }),
          confirmLabel: t('core:chat.fileChanges.dialogs.deleteOne.confirm', { defaultValue: 'Delete' }),
          cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
          tone: 'danger',
        }
      : {
          title: t('core:chat.fileChanges.dialogs.undoAll.title', { defaultValue: 'Undo these changes?' }),
          message: t('core:chat.fileChanges.dialogs.undoAll.message', { defaultValue: '{count, plural, one {# file goes back to its earlier version.} other {# files go back to their earlier versions.}}', count: eligible.length }),
          confirmLabel: t('core:chat.fileChanges.dialogs.undoOne.confirm', { defaultValue: 'Undo' }),
          cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
          tone: 'warning',
        })
    if (!ok) return
    setBulkBusy(mode)
    setFeedback('')
    try {
      const result = await window.addom.artifacts.undoTurnFileChanges(projectFolder, eligible.map((row) => buildTurnUndoRequest(row)))
      const text = bulkSummaryText(t, created, result?.summary && typeof result.summary === 'object' ? result.summary : {})
      setFeedback(text)
      logActivity(eligible[0], text)
    } catch (error) {
      setFeedback(String(error?.message || (created
        ? t('core:chat.fileChanges.feedback.deleteAllFailed', { defaultValue: 'Could not delete the files.' })
        : t('core:chat.fileChanges.feedback.undoAllFailed', { defaultValue: 'Could not undo the changes.' }))))
    } finally {
      setBulkBusy('')
      await refreshLatest()
    }
  }

  return {
    feedback,
    bulkBusy,
    undoableCount: undoableRows.length,
    deletableCount: deletableRows.length,
    syncStatusOf,
    rowActionState,
    openInEditor,
    openDocument,
    openArtifacts,
    copyPath,
    revertOne,
    revertAll,
  }
}

import { detectHighlightLanguage } from '../../../common/editor/file-languages.mjs'
import { highlightCode } from './composer-highlight.mjs'
import i18n from '../../i18n/init.mjs'
import { createRendererTranslator } from '../../i18n/index.mjs'

function getRendererTranslator() {
  return createRendererTranslator({
    locale: i18n?.resolvedLanguage || i18n?.language || 'en',
    namespaces: ['core'],
  })
}

export function basenameFromPath(filePath = '') {
  const clean = String(filePath || '').trim().replace(/\\/g, '/')
  const base = clean.split('/').pop() || clean
  return base
}

export const inferCodeLanguageFromPath = detectHighlightLanguage

export { highlightCode }

function normalizedRowChangeType(row = {}) {
  return String(row?.fileChange?.changeType || '').trim().toLowerCase()
}

/**
 * What the turn as a whole did to the file. A file the turn created and then
 * edited again is still a created file, whatever its last write says.
 */
export function resolveTurnChangeType(row = {}) {
  const latest = normalizedRowChangeType(row)
  const baseline = String(row?.fileChange?.turnBaselineChangeType || '').trim().toLowerCase()
  if (baseline === 'created' && latest !== 'deleted') return 'created'
  return latest
}

export function isCreatedFileChange(row = {}) {
  return resolveTurnChangeType(row) === 'created'
}

/**
 * The revision an undo restores: the file as it was before the turn's first
 * write, not before its last one.
 */
export function resolveTurnUndoPrevRevId(row = {}) {
  if (isCreatedFileChange(row)) return ''
  return String(row?.fileChange?.turnBaselinePrevRevId || row?.fileChange?.prevRevId || '').trim()
}

export function buildTurnUndoRequest(row = {}) {
  return {
    filePath: String(row?.fileChange?.filePath || '').trim(),
    newRevId: String(row?.fileChange?.newRevId || ''),
    prevRevId: resolveTurnUndoPrevRevId(row),
    changeType: resolveTurnChangeType(row),
    sequence: Number(row?.sequence || 0) || 0,
  }
}

export function mapLatestRevisionRows(latestRows = []) {
  const next = {}
  for (const item of Array.isArray(latestRows) ? latestRows : []) {
    const filePath = String(item?.filePath || '').trim()
    if (!filePath) continue
    next[filePath] = {
      latestId: String(item?.latestId || ''),
      latestRev: Number(item?.latestRev || 0) || 0,
      latestSource: String(item?.latestSource || ''),
      latestNote: String(item?.latestNote || ''),
      latestPrevRevId: String(item?.latestPrevRevId || ''),
      latestContentLength: Math.max(0, Number(item?.latestContentLength || 0) || 0),
      latestAt: Number(item?.latestAt || 0) || 0,
      diskChanged: item?.diskChanged === true,
      laterRevisions: (Array.isArray(item?.laterRevisions) ? item.laterRevisions : []).map((revision) => ({
        rev: Number(revision?.rev || 0) || 0,
        source: String(revision?.source || ''),
        note: String(revision?.note || ''),
        originThreadId: String(revision?.originThreadId || ''),
        originTurnId: String(revision?.originTurnId || ''),
      })),
    }
  }
  return next
}

const OUTSIDE_CHANGE_NOTE = 'Changed outside ADDOM'

/**
 * Says what changed a file after this row's revision, from the revisions recorded since:
 * 'outside' (edited outside ADDOM), 'you' (edited by hand in ADDOM), 'restored' (an older
 * version put back), 'thread' (a later turn of this thread) or 'other_thread'.
 */
export function describeLaterFileChange(row = {}, latest = null) {
  const rowRev = Number(row?.fileChange?.rev || 0) || 0
  const rowThreadId = String(row?.activity?.threadId || row?.threadId || '').trim()
  const later = (Array.isArray(latest?.laterRevisions) ? latest.laterRevisions : [])
    .filter((revision) => rowRev > 0 && revision.rev > rowRev)
  if (later.some((revision) => revision.source === 'baseline' && revision.note === OUTSIDE_CHANGE_NOTE)) return 'outside'
  if (later.some((revision) => revision.source === 'manual_edit')) return 'you'
  const writes = later.filter((revision) => revision.source !== 'baseline')
  const newest = writes[0] || null
  if (newest && String(newest.source).startsWith('manual_')) return 'restored'
  if (newest?.originThreadId && rowThreadId && newest.originThreadId !== rowThreadId) return 'other_thread'
  return 'thread'
}

export function isRenamedFileChange(row = {}) {
  return resolveTurnChangeType(row) === 'renamed'
}

export function isUndoableFileChange(row = {}) {
  // Undo restores one path; a rename would need its old name back too.
  if (isCreatedFileChange(row) || isRenamedFileChange(row)) return false
  return !!resolveTurnUndoPrevRevId(row)
}

export function isDeletableCreatedFileChange(row = {}) {
  if (!isCreatedFileChange(row)) return false
  return !!String(row?.fileChange?.newRevId || '').trim()
}

export function deriveRowSyncStatus(row = {}, latest = null, options = {}) {
  const t = getRendererTranslator()
  const current = latest && typeof latest === 'object' ? latest : null
  const rowNewRevId = String(row?.fileChange?.newRevId || '').trim()
  const latestId = String(current?.latestId || '').trim()
  const latestSource = String(current?.latestSource || '').trim().toLowerCase()
  const latestPrevRevId = String(current?.latestPrevRevId || '').trim()
  const latestContentLength = Math.max(0, Number(current?.latestContentLength || 0) || 0)
  const turnState = String(options?.turnState || '').trim().toLowerCase()

  if (!rowNewRevId) {
    if (turnState === 'cancelled') {
      return {
        kind: 'discarded',
        label: t('chat.fileChanges.syncStatus.discardedDraft', { defaultValue: 'discarded draft' }),
        toneClass: 'text-warning-soft',
      }
    }
    return {
      kind: 'untracked',
      label: t('chat.fileChanges.syncStatus.draftUntracked', { defaultValue: 'not recorded by ADDOM' }),
      title: t('chat.fileChanges.syncStatus.draftUntrackedTitle', { defaultValue: 'ADDOM kept no saved version of this change, so it cannot be undone from here.' }),
      toneClass: 'text-warning-soft',
    }
  }
  // Only a write that landed on a revision it did not read is a conflict: the turn's change and
  // the other change are both in the file and need a look.
  if (row?.fileChange?.conflict === true && (!latestId || latestId === rowNewRevId)) {
    return {
      kind: 'conflict',
      label: t('chat.fileChanges.syncStatus.conflict', { defaultValue: 'conflict' }),
      title: t('chat.fileChanges.syncStatus.conflictTitle', { defaultValue: 'Another change landed on this file while this turn was editing it. Review the diff.' }),
      toneClass: 'text-danger-soft',
    }
  }
  const outside = {
    kind: 'outside',
    label: t('chat.fileChanges.syncStatus.changedOutside', { defaultValue: 'changed outside ADDOM' }),
    title: t('chat.fileChanges.syncStatus.changedOutsideTitle', { defaultValue: 'The file was changed outside ADDOM after this turn. Undo is off so that change is kept.' }),
    toneClass: 'text-warning-soft',
  }
  if (!latestId || latestId === rowNewRevId) {
    // The current version: nothing to say unless the file on disk has moved on without ADDOM.
    if (current?.diskChanged === true) return outside
    return { kind: 'active', label: '', toneClass: '' }
  }

  const resolvedByManualRollback = latestSource === 'manual_rollback' && latestPrevRevId === rowNewRevId
  if (resolvedByManualRollback) {
    if (isCreatedFileChange(row) && latestContentLength === 0) {
      return {
        kind: 'deleted',
        label: t('chat.fileChanges.syncStatus.deleted', { defaultValue: 'deleted' }),
        toneClass: 'text-danger-soft',
      }
    }
    return {
      kind: 'undone',
      label: t('chat.fileChanges.syncStatus.undone', { defaultValue: 'undone' }),
      toneClass: 'text-warning-soft',
    }
  }

  const later = current?.diskChanged === true ? 'outside' : describeLaterFileChange(row, current)
  if (later === 'outside') return outside
  const titles = {
    thread: t('chat.fileChanges.syncStatus.changedLaterThreadTitle', { defaultValue: 'A later turn changed this file again. Undo it from that turn.' }),
    other_thread: t('chat.fileChanges.syncStatus.changedLaterOtherThreadTitle', { defaultValue: 'Another thread changed this file after this turn. Undo it from there.' }),
    you: t('chat.fileChanges.syncStatus.changedLaterYouTitle', { defaultValue: 'You edited this file after this turn, so undo is off.' }),
    restored: t('chat.fileChanges.syncStatus.changedLaterRestoredTitle', { defaultValue: 'An earlier version of this file was restored after this turn.' }),
  }
  return {
    kind: 'superseded',
    later,
    label: t('chat.fileChanges.syncStatus.changedLater', { defaultValue: 'changed later' }),
    title: titles[later] || titles.thread,
    toneClass: 'text-text-muted',
  }
}

const MAX_FILE_PREVIEW_LINES = 20_000
const MAX_FILE_PREVIEW_BYTES = 1_500_000

function countTextLines(text = '') {
  const value = String(text ?? '')
  if (!value) return 0
  let lineCount = 1
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 10) lineCount += 1
  }
  return lineCount
}

export function previewLimitMessage({ lineCount = 0 } = {}) {
  const t = getRendererTranslator()
  const normalizedLineCount = Math.max(0, Number(lineCount || 0) || 0)
  if (normalizedLineCount > 0) {
    return t('chat.fileChanges.preview.limitWithLineCount', {
      defaultValue: 'File size exceeds preview limits ({{lineCount}} lines). Open in editor or [[canon:artifacts]] to inspect changes.',
      lineCount: normalizedLineCount.toLocaleString(),
    })
  }
  return t('chat.fileChanges.preview.limitNoLineCount', {
    defaultValue: 'File size exceeds preview limits. Preview is disabled above {{maxLines}} lines.',
    maxLines: MAX_FILE_PREVIEW_LINES.toLocaleString(),
  })
}

export function isLikelyOversizedForPreview(row = {}) {
  const contentBytes = Number(row?.fileChange?.contentBytes || 0) || 0
  return contentBytes > MAX_FILE_PREVIEW_BYTES
}

export function getPreviewLimitState(beforeText = '', afterText = '') {
  const beforeLineCount = countTextLines(beforeText)
  const afterLineCount = countTextLines(afterText)
  const maxLineCount = Math.max(beforeLineCount, afterLineCount)
  if (maxLineCount > MAX_FILE_PREVIEW_LINES) {
    return {
      blocked: true,
      lineCount: maxLineCount,
      message: previewLimitMessage({ lineCount: maxLineCount }),
    }
  }
  return {
    blocked: false,
    lineCount: maxLineCount,
    message: '',
  }
}

export function rowKeyFromEntry(row = {}) {
  return String(row?.key || row?.fileChange?.filePath || '').trim()
}

export function rowSignature(row = {}) {
  const key = rowKeyFromEntry(row)
  const newRevId = String(row?.fileChange?.newRevId || '').trim()
  const prevRevId = String(row?.fileChange?.prevRevId || '').trim()
  const filePath = String(row?.fileChange?.filePath || '').trim()
  const changeType = String(row?.fileChange?.changeType || '').trim().toLowerCase()
  const addedLines = Number(row?.fileChange?.addedLines || 0) || 0
  const removedLines = Number(row?.fileChange?.removedLines || 0) || 0
  const diffText = String(row?.fileChange?.diffText || '')
  return [key, filePath, newRevId, prevRevId, changeType, addedLines, removedLines, diffText.length].join('|')
}

export function liveRowStateMapEqual(left = {}, right = {}) {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    const a = left[key] && typeof left[key] === 'object' ? left[key] : {}
    const b = right[key] && typeof right[key] === 'object' ? right[key] : {}
    if (a.isLive !== b.isLive) return false
    if (a.revisionId !== b.revisionId) return false
    if (a.diffReady !== b.diffReady) return false
    if (a.diffFailed !== b.diffFailed) return false
    if (Number(a.lastUpdatedAt || 0) !== Number(b.lastUpdatedAt || 0)) return false
  }
  return true
}

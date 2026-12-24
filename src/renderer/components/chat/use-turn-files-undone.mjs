import { useEffect, useMemo, useState } from 'react'
import { deriveRowSyncStatus, rowSignature } from './turn-file-changes-card-helpers.mjs'
import { readLatestRevisions, subscribeLatestRevisions } from './turn-latest-revisions.mjs'

// A file the turn created reads "deleted" once undone: its undo removed it.
const UNDONE_KINDS = new Set(['undone', 'deleted'])

/** True when every file a turn changed has since been undone, read from the files' latest revisions. */
export function turnRowsAllUndone(rows = [], latestByFilePath = {}) {
  const list = Array.isArray(rows) ? rows : []
  if (list.length === 0) return false
  return list.every((row) => {
    const filePath = String(row?.fileChange?.filePath || '').trim()
    if (!filePath) return false
    return UNDONE_KINDS.has(deriveRowSyncStatus(row, latestByFilePath[filePath] || null, { turnState: row?.turnState || '' }).kind)
  })
}

/**
 * Whether a turn's file changes were undone, so its row in the chat can say so. It reads the
 * same latest revisions the Changes panel reads, and again whenever one of the files changes.
 * Rows share one batched, cached read per project (turn-latest-revisions.mjs).
 */
export function useTurnFilesUndone(rows = [], projectFolder = '') {
  const list = useMemo(() => (Array.isArray(rows) ? rows : []), [rows])
  const digest = useMemo(() => list.map((row) => rowSignature(row)).join('||'), [list])
  const [undone, setUndone] = useState(false)

  useEffect(() => {
    const paths = Array.from(new Set(list.map((row) => String(row?.fileChange?.filePath || '').trim()).filter(Boolean)))
    if (!projectFolder || paths.length === 0) {
      setUndone(false)
      return undefined
    }
    let cancelled = false
    // Reads can overlap when files change quickly; only the latest one sets the mark.
    let latestRead = 0
    const read = () => {
      const readId = ++latestRead
      readLatestRevisions(projectFolder, paths)
        .then((latestByFilePath) => {
          if (!cancelled && readId === latestRead) setUndone(turnRowsAllUndone(list, latestByFilePath))
        })
        .catch(() => {})
    }
    read()
    const tracked = new Set(paths)
    const unsubscribe = subscribeLatestRevisions((changedPath) => {
      if (!changedPath || tracked.has(changedPath)) read()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [projectFolder, digest]) // eslint-disable-line react-hooks/exhaustive-deps

  return undone
}

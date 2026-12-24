import React, { useMemo } from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { computeLineDiff } from './diff/line-diff.mjs'
import { DiffLine, DiffStats } from './diff/DiffComponents.jsx'
import { DIFF_LINE_RAIL_TRACK } from './diff/diff-hunk-grouping.mjs'

export default function WriteDiffView({ filePath, prevContent, newContent }) {
  const { t } = useRendererTranslation(['core'])
  const diff = useMemo(
    () => computeLineDiff(prevContent ?? '', newContent ?? ''),
    [prevContent, newContent],
  )

  const isNewFile = prevContent === null || prevContent === ''

  const rows = useMemo(() => {
    const result = []
    diff.forEach((seg, si) => {
      seg.lines.forEach((line, li) => {
        result.push({
          key: `${si}-${li}`,
          type: seg.type,
          oldLine: line.oldLine,
          newLine: line.newLine,
          text: line.text,
          unchangedCount: seg.hiddenLines?.length || 0,
          expandable: seg.type === 'ellipsis' && Array.isArray(seg.hiddenLines) && seg.hiddenLines.length > 0,
        })
      })
    })
    return result
  }, [diff])

  const lineNumberDigits = useMemo(() => {
    let largest = 0
    for (const row of rows) {
      largest = Math.max(largest, Number(row.oldLine || 0) || 0, Number(row.newLine || 0) || 0)
    }
    return Math.max(2, String(largest || 0).length)
  }, [rows])

  const gridTemplate = useMemo(
    () => `calc(${lineNumberDigits}ch + 1.75rem) ${DIFF_LINE_RAIL_TRACK} minmax(0, 1fr)`,
    [lineNumberDigits],
  )

  return (
    <div>
      {/* File path + status */}
      <div className="flex items-center gap-2 mb-2">
        <p className="text-text-muted text-xs uppercase tracking-wider">{t('core:toolApprovalOverlay.diff.file', { defaultValue: 'file' })}</p>
        <p className="select-text text-text-primary text-xs font-mono">{filePath}</p>
        {isNewFile && (
          <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-success-bg text-success">
            {t('core:toolApprovalOverlay.diff.newFile', { defaultValue: 'new file' })}
          </span>
        )}
      </div>

      {/* Diff */}
      <div className="bg-surface rounded-lg border border-surface-border overflow-auto max-h-[45vh] font-mono text-xs leading-5">
        {diff.length === 0 ? (
          <p className="text-text-muted px-4 py-3">{t('core:toolApprovalOverlay.diff.noChanges', { defaultValue: 'No changes detected.' })}</p>
        ) : (
          <pre className="m-0 px-1 py-1">
            <code className="block font-mono">
              {rows.map((row) => (
                <DiffLine
                  key={row.key}
                  type={row.type}
                  oldLine={row.oldLine}
                  newLine={row.newLine}
                  text={row.text}
                  unchangedCount={row.unchangedCount}
                  gridTemplate={gridTemplate}
                  changeLabel={row.type === 'added'
                    ? t('core:chat.diff.addedLine', { defaultValue: 'Added line' })
                    : row.type === 'removed'
                      ? t('core:chat.diff.removedLine', { defaultValue: 'Removed line' })
                      : ''}
                />
              ))}
            </code>
          </pre>
        )}
      </div>

      {/* Stats */}
      <DiffStats diff={diff} />
    </div>
  )
}

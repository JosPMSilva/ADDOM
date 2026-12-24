
function clampLineNumber(lineCount, lineNumber) {
  const maxLine = Math.max(1, Number(lineCount || 1) || 1)
  const nextLine = Math.max(1, Number(lineNumber || 1) || 1)
  return Math.min(maxLine, nextLine)
}

function escapeMarkdownCode(value = '') {
  return String(value || '').replace(/```/g, '` ` `')
}

function buildHunkPreviewText(hunk = {}, maxLines = 12) {
  const lines = Array.isArray(hunk?.lines) ? hunk.lines : []
  const preview = []
  const limit = Math.max(1, Number(maxLines || 12) || 12)
  for (let index = 0; index < lines.length && preview.length < limit; index += 1) {
    const line = lines[index]
    const prefix = (
      line?.type === 'add' ? '+'
        : line?.type === 'delete' ? '-'
          : line?.type === 'note' ? '\\'
            : ' '
    )
    preview.push(`${prefix}${String(line?.text || '')}`)
  }
  if (lines.length > preview.length) {
    preview.push(`... ${lines.length - preview.length} more line(s)`)
  }
  return preview.join('\n')
}

export function getGitHunkAnchor(hunk = {}, modelLineCount = 1) {
  const lineCount = Math.max(1, Number(modelLineCount || 1) || 1)
  const newStart = Math.max(1, Number(hunk?.newStart || 1) || 1)
  const newCount = Math.max(0, Number(hunk?.newCount || 0) || 0)
  if (newCount > 0) {
    return {
      lineNumber: clampLineNumber(lineCount, newStart),
      isDeletedAnchor: false,
    }
  }
  if (newStart <= lineCount) {
    return {
      lineNumber: Math.max(1, newStart),
      isDeletedAnchor: true,
    }
  }
  return {
    lineNumber: lineCount,
    isDeletedAnchor: true,
  }
}

export function buildGitHunkHoverMarkdown(hunk = {}) {
  const header = String(hunk?.header || '').trim()
  const previewText = buildHunkPreviewText(hunk)
  const parts = ['**Git change**']
  if (header) parts.push(`\`${escapeMarkdownCode(header)}\``)
  if (previewText) {
    parts.push(`\`\`\`diff\n${escapeMarkdownCode(previewText)}\n\`\`\``)
  }
  return parts.join('\n\n')
}

// The lines of a hunk that changed, as runs: Git pads a hunk with unchanged lines, which get no mark.
// A run that only deletes marks the line now in its place.
function getChangedRuns(hunk, anchor, lineCount) {
  const runs = []
  let run = null
  let lineNumber = Math.max(1, Number(hunk?.newStart || 1) || 1)
  for (const line of Array.isArray(hunk?.lines) ? hunk.lines : []) {
    if (line?.type === 'note') continue
    if (line?.type !== 'add' && line?.type !== 'delete') {
      run = null
      lineNumber += 1
      continue
    }
    if (!run) {
      run = { start: lineNumber, added: 0, deleted: 0 }
      runs.push(run)
    }
    if (line.type === 'delete') run.deleted += 1
    else {
      run.added += 1
      lineNumber += 1
    }
  }
  if (runs.length === 0) return []
  return runs.map(({ start, added, deleted }) => ({
    kind: added === 0 ? 'deleted' : deleted === 0 ? 'added' : 'modified',
    start: anchor.isDeletedAnchor ? anchor.lineNumber : clampLineNumber(lineCount, start),
    end: anchor.isDeletedAnchor ? anchor.lineNumber : clampLineNumber(lineCount, start + Math.max(1, added) - 1),
  }))
}

function getOverviewRulerLane(monaco) {
  return monaco?.editor?.OverviewRulerLane?.Left ?? 1
}

function getMinimapPosition(monaco) {
  return monaco?.editor?.MinimapPosition?.Gutter ?? 2
}

export function buildMonacoGitDecorations(monaco, model, gitDiff = null) {
  if (!monaco || !model || gitDiff?.status !== 'ok' || gitDiff?.dirtyBufferBlocked === true) {
    return {
      decorations: [],
      anchorsByHunkId: new Map(),
      lineToHunkId: new Map(),
    }
  }

  const lineCount = Math.max(1, Number(model.getLineCount?.() || 1) || 1)
  // Monaco counts the empty line after a final newline; Git does not.
  const lastLine = lineCount > 1 && model.getLineContent?.(lineCount) === '' ? lineCount - 1 : lineCount
  const decorations = []
  const anchorsByHunkId = new Map()
  const lineToHunkId = new Map()

  for (const hunk of Array.isArray(gitDiff?.hunks) ? gitDiff.hunks : []) {
    if (!hunk?.id) continue
    const anchor = getGitHunkAnchor(hunk, lineCount)
    const runs = getChangedRuns(hunk, anchor, lineCount)
    if (runs.length === 0) continue
    const hoverMessage = { value: buildGitHunkHoverMarkdown(hunk) }
    for (const { kind, start, end } of runs) {
      // A file that is new from end to end keeps the marks in its margin; a tint on every line says nothing.
      const wholeFile = kind === 'added' && start === 1 && end >= lastLine
      decorations.push({
        range: new monaco.Range(start, 1, end, 1),
        options: {
          isWholeLine: true,
          className: wholeFile ? 'addom-git-line-hitbox' : `addom-git-line-hitbox addom-git-line-${kind}`,
          linesDecorationsClassName: `addom-git-lines addom-git-lines-${kind}`,
          lineNumberClassName: `addom-git-line-number addom-git-line-number-${kind}`,
          // Theme colours by name, so a switch between dark and light recolours the marks.
          overviewRuler: {
            color: { id: `editorOverviewRuler.${kind}Foreground` },
            position: getOverviewRulerLane(monaco),
          },
          minimap: {
            color: { id: `minimapGutter.${kind}Background` },
            position: getMinimapPosition(monaco),
          },
          hoverMessage,
          glyphMarginHoverMessage: hoverMessage,
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      })
      for (let lineNumber = start; lineNumber <= end; lineNumber += 1) {
        if (!lineToHunkId.has(lineNumber)) lineToHunkId.set(lineNumber, hunk.id)
      }
    }
    // The change's buttons open at its first changed line.
    anchorsByHunkId.set(hunk.id, { ...anchor, lineNumber: runs[0].start })
  }

  return { decorations, anchorsByHunkId, lineToHunkId }
}

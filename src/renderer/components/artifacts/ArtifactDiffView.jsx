import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DiffEditor } from '@monaco-editor/react'
import '../../monaco-setup.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useMonacoLoadGuard } from '../editor/use-monaco-load-guard.jsx'
import { bindMonacoAppearance, resolveAddomMonacoThemeId } from '../../theme/specialized-theme-adapters.mjs'
import { MONACO_OPTIONS, monacoUnicodeHighlight } from '../editor/editor-monaco-helpers.mjs'

// The editor's font, line height, gutter and scrollbars, so a file reads the same in both panels.
const DIFF_OPTIONS = {
  fontSize: MONACO_OPTIONS.fontSize,
  fontLigatures: MONACO_OPTIONS.fontLigatures,
  lineHeight: MONACO_OPTIONS.lineHeight,
  lineNumbersMinChars: MONACO_OPTIONS.lineNumbersMinChars,
  // Room for the diff's +/- marks between the line numbers and the code.
  lineDecorationsWidth: 18,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  renderSideBySide: true,
  // Always side by side. Monaco starts at width 0, so its narrow-space switch built the diff inline first
  // and left the original side with wrapping forced off; File history is never that narrow.
  useInlineViewWhenSpaceIsLimited: false,
  // Indentation is a change like any other, and in some languages the whole change; the line counts include it.
  ignoreTrimWhitespace: false,
  readOnly: true,
  overviewRulerBorder: false,
  padding: MONACO_OPTIONS.padding,
  scrollbar: MONACO_OPTIONS.scrollbar,
}

function readDiffModel(monaco, path) {
  if (!monaco?.editor || !path) return null
  try {
    return monaco.editor.getModel(monaco.Uri.parse(path)) ?? null
  } catch {
    return null
  }
}

function isDiffModelAttached(editor, model) {
  if (!model) return false
  try {
    const attached = editor?.getModel?.()
    return attached?.original === model || attached?.modified === model
  } catch {
    return false
  }
}

function readDiffContainerSize(node) {
  if (!node?.getBoundingClientRect) return { width: 0, height: 0 }
  const rect = node.getBoundingClientRect()
  return {
    width: Math.max(0, Math.round(rect.width)),
    height: Math.max(0, Math.round(rect.height)),
  }
}

/**
 * File history's diff of one comparison. Layout, changes-only and the comparison are fixed for the
 * editor's life (the caller keys it on all three): Monaco forces the hidden original side's wrapping
 * off in the inline view and does not undo it, it folds unchanged regions only when a diff is first
 * computed, and models swapped under a mounted diff keep the old diff's decorations.
 *
 * `liveModelPath` puts an open file's own text on the right, editable, with arrows that take a change
 * from the left. That text belongs to the editor and outlives the comparison, and the editor's theme
 * stays on, since Monaco has one theme for all its editors.
 */
export default function ArtifactDiffView({ base, head, comparison = '', language, filePath, wrapLines, sideBySide = true, changesOnly = false, liveModelPath = '', onLiveMount = null }) {
  const diffOptions = React.useMemo(() => ({
    ...DIFF_OPTIONS,
    renderSideBySide: sideBySide,
    diffWordWrap: wrapLines ? 'on' : 'off',
    hideUnchangedRegions: { enabled: changesOnly },
    unicodeHighlight: monacoUnicodeHighlight(language),
    // The arrows sit in the glyph margin, which the right side leaves out unless asked.
    ...(liveModelPath ? { readOnly: false, originalEditable: false, renderMarginRevertIcon: true, renderGutterMenu: false, glyphMargin: true } : {}),
  }), [changesOnly, language, liveModelPath, sideBySide, wrapLines])
  const { t } = useRendererTranslation(['core'])
  const rootRef = useRef(null)
  const editorRef = useRef(null)
  const monacoRef = useRef(null)
  const resizeFrameRef = useRef(0)
  const editorSizeRef = useRef({ width: 0, height: 0 })
  const [editorSize, setEditorSize] = useState({ width: 0, height: 0 })
  const fileModelKey = encodeURIComponent(String(filePath || '__empty__'))
  const comparisonKey = encodeURIComponent(comparison || 'current')
  const originalPath = `inmemory://addom/diff/${fileModelKey}/${comparisonKey}/base`
  const modifiedPath = liveModelPath || `inmemory://addom/diff/${fileModelKey}/${comparisonKey}/head`
  // The models this view made, and so removes; the live one is not among them.
  const modelPathsRef = useRef(null)
  modelPathsRef.current = [originalPath, liveModelPath ? '' : modifiedPath]
  const loadingFallback = (
    <div className="flex items-center justify-center h-full bg-surface">
      <p className="text-text-muted text-xs animate-pulse">
        {t('artifacts.diffLoading', { defaultValue: 'Preparing artifact diff view…' })}
      </p>
    </div>
  )
  const { handleMount, loadingElement } = useMonacoLoadGuard({
    onMount: (editor, monaco) => {
      editorRef.current = editor
      monacoRef.current = monaco
      bindMonacoAppearance(monaco, { diff: !liveModelPath, editor })
      const nextSize = readDiffContainerSize(rootRef.current)
      if (nextSize.width > 0 && nextSize.height > 0) {
        editorSizeRef.current = nextSize
        setEditorSize(nextSize)
        editor.layout(nextSize)
      }
      if (liveModelPath) {
        editor.getModifiedEditor().focus()
        onLiveMount?.(editor, monaco)
      }
    },
    loadingFallback,
    timeoutMessage: t('artifacts.diffTimeout', {
      defaultValue: 'Diff runtime failed to initialize. Reload the app.',
    }),
  })
  const relayout = useCallback((sizeOverride = null) => {
    const nextSize = sizeOverride ?? readDiffContainerSize(rootRef.current)
    if (!nextSize.width || !nextSize.height) return nextSize

    const prevSize = editorSizeRef.current
    if (prevSize.width !== nextSize.width || prevSize.height !== nextSize.height) {
      editorSizeRef.current = nextSize
      setEditorSize(nextSize)
    }

    try {
      editorRef.current?.layout(nextSize)
    } catch {
      // Diff editor can already be disposed during panel switches.
    }

    return nextSize
  }, [])

  // The first size is read before paint, so a step to another comparison does not flash the loading text.
  useLayoutEffect(() => {
    relayout()
  }, [relayout])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    return () => {
      // The models outlive the editor (the library keeps them); once it is gone, this comparison's go too.
      const paths = modelPathsRef.current
      const monaco = monacoRef.current
      window.setTimeout(() => {
        // A layout change remounts the same comparison, whose new editor may hold these models already.
        const editors = monaco?.editor?.getDiffEditors?.() ?? []
        for (const path of paths) {
          const model = readDiffModel(monaco, path)
          if (!model || editors.some((editor) => isDiffModelAttached(editor, model))) continue
          try {
            model.dispose()
          } catch {
            // Best-effort cleanup only.
          }
        }
      }, 0)
    }
  }, [])

  const remeasureFonts = useCallback(() => {
    try {
      monacoRef.current?.editor?.remeasureFonts?.()
    } catch {
      // Ignore Monaco font remeasure failures during teardown.
    }
    relayout()
  }, [relayout])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const relayoutLater = () => {
      if (resizeFrameRef.current) {
        window.cancelAnimationFrame(resizeFrameRef.current)
      }
      resizeFrameRef.current = window.requestAnimationFrame(() => {
        resizeFrameRef.current = 0
        relayout()
      })
    }

    const onWindowResize = () => relayoutLater()
    window.addEventListener('resize', onWindowResize)

    let resizeObserver = null
    if (typeof ResizeObserver !== 'undefined' && rootRef.current) {
      resizeObserver = new ResizeObserver(() => relayoutLater())
      resizeObserver.observe(rootRef.current)
    }

    return () => {
      if (resizeFrameRef.current) {
        window.cancelAnimationFrame(resizeFrameRef.current)
        resizeFrameRef.current = 0
      }
      window.removeEventListener('resize', onWindowResize)
      resizeObserver?.disconnect?.()
    }
  }, [relayout])

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return undefined

    let cancelled = false
    const runRemeasure = () => {
      if (cancelled) return
      remeasureFonts()
    }

    const ready = document.fonts.ready
    if (ready && typeof ready.then === 'function') {
      ready.then(runRemeasure).catch(() => { })
    }

    const fontSet = document.fonts
    if (typeof fontSet.addEventListener === 'function') {
      fontSet.addEventListener('loadingdone', runRemeasure)
      return () => {
        cancelled = true
        fontSet.removeEventListener('loadingdone', runRemeasure)
      }
    }

    return () => {
      cancelled = true
    }
  }, [remeasureFonts])

  const hasMeasuredSize = editorSize.width > 0 && editorSize.height > 0

  return (
    <div ref={rootRef} className="h-full min-h-0 min-w-0 w-full overflow-hidden addom-artifact-diff">
      {hasMeasuredSize ? (
        <DiffEditor
          original={base}
          modified={head}
          language={language}
          width={editorSize.width}
          height={editorSize.height}
          originalModelPath={originalPath}
          modifiedModelPath={modifiedPath}
          keepCurrentOriginalModel
          keepCurrentModifiedModel
          theme={resolveAddomMonacoThemeId({ diff: !liveModelPath })}
          options={diffOptions}
          onMount={handleMount}
          loading={loadingElement}
        />
      ) : (
        loadingFallback
      )}
    </div>
  )
}

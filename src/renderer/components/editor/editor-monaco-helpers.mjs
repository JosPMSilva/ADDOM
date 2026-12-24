import {
  bindMonacoAppearance,
  ensureAddomMonacoTheme,
  resolveAddomMonacoThemeId,
} from '../../theme/specialized-theme-adapters.mjs'

export { bindMonacoAppearance, resolveAddomMonacoThemeId }

export const MONACO_OPTIONS = {
  fontSize: 13,
  fontLigatures: true,
  lineHeight: 21,
  // Three digits before the gutter grows; Monaco widens it for longer files.
  lineNumbersMinChars: 3,
  // A little air between the tab line and the first line of code.
  padding: { top: 8 },
  minimap: { enabled: true, scale: 1 },
  // No blank screen after the last line: the scrollbar's overview marks then sit level with their lines
  // on a file shorter than the editor, and in proportion on a longer one.
  scrollBeyondLastLine: false,
  wordWrap: 'off',
  renderWhitespace: 'selection',
  renderLineHighlight: 'all',
  smoothScrolling: true,
  cursorBlinking: 'smooth',
  cursorSmoothCaretAnimation: 'on',
  bracketPairColorization: { enabled: true },
  guides: { bracketPairs: true, indentation: true },
  glyphMargin: true,
  renderValidationDecorations: 'on',
  formatOnPaste: true,
  tabSize: 2,
  insertSpaces: true,
  overviewRulerBorder: false,
  automaticLayout: false,
  scrollbar: {
    useShadows: false,
    // The same lane as the app's scrollbars: a 6px thumb, 2px clear of each edge.
    verticalScrollbarSize: 10,
    horizontalScrollbarSize: 10,
    verticalSliderSize: 6,
    horizontalSliderSize: 6,
  },
}

// Prose uses curly quotes and dashes, which Monaco boxes as look-alike characters. Markdown turns that
// off, as VS Code does. Invisible characters stay marked: they can hide text.
export function monacoUnicodeHighlight(language = '') {
  return { ambiguousCharacters: language !== 'markdown' }
}

export function ensureTheme(monaco) {
  ensureAddomMonacoTheme(monaco)
}

export const ADDOM_LINT_OWNER = 'addom-eslint-lite'
export const ADDOM_ESLINT_OWNER = 'addom-eslint-engine'
export const ADDOM_EDITOR_SERVICE_OWNER = 'addom-editor-service'
export const ESLINT_DEBOUNCE_MS = 500
export const OUTLINE_DEBOUNCE_MS = 250

function normalizeEditorLanguageId(language = '') {
  return String(language || '').trim().toLowerCase()
}

export function clearCustomLintMarkers(monaco, model) {
  monaco.editor.setModelMarkers(model, ADDOM_LINT_OWNER, [])
  monaco.editor.setModelMarkers(model, ADDOM_ESLINT_OWNER, [])
  monaco.editor.setModelMarkers(model, ADDOM_EDITOR_SERVICE_OWNER, [])
}

function mapEditorServiceSeverity(monaco, severity, fatal = false) {
  if (fatal || Number(severity || 0) >= 2) return monaco.MarkerSeverity.Error
  if (Number(severity || 0) <= 0) return monaco.MarkerSeverity.Info
  return monaco.MarkerSeverity.Warning
}

export function mapEditorServiceDiagnosticsToMonaco(monaco, diagnostics = []) {
  return (Array.isArray(diagnostics) ? diagnostics : []).map((diagnostic) => ({
    startLineNumber: Math.max(1, Number(diagnostic.line || 1) || 1),
    startColumn: Math.max(1, Number(diagnostic.column || 1) || 1),
    endLineNumber: Math.max(1, Number(diagnostic.endLine || diagnostic.line || 1) || 1),
    endColumn: Math.max(
      1,
      Number(diagnostic.endColumn || (Number(diagnostic.column || 1) + 1)) || (Math.max(1, Number(diagnostic.column || 1) || 1) + 1),
    ),
    message: String(diagnostic.message || '').trim() || 'Issue',
    code: String(diagnostic.ruleId || '').trim() || undefined,
    source: String(diagnostic.source || 'editor-service').trim() || 'editor-service',
    severity: mapEditorServiceSeverity(monaco, diagnostic.severity, diagnostic.fatal === true),
  }))
}

export function applyEditorServiceMarkers(monaco, model, diagnostics = []) {
  monaco.editor.setModelMarkers(
    model,
    ADDOM_EDITOR_SERVICE_OWNER,
    mapEditorServiceDiagnosticsToMonaco(monaco, diagnostics),
  )
}

export function applyEditorServiceDiagnosticPolicy(monaco, language, mode = 'syntax-only') {
  const languageId = normalizeEditorLanguageId(language)
  if (languageId !== 'javascript' && languageId !== 'typescript') return
  const ts = monaco?.typescript
  if (!ts) return
  const defaults = languageId === 'typescript' ? ts.typescriptDefaults : ts.javascriptDefaults
  if (!defaults?.setDiagnosticsOptions) return

  const syntaxOnly = mode === 'syntax-only' || mode === 'provider'
  defaults.setDiagnosticsOptions({
    noSemanticValidation: syntaxOnly,
    noSyntaxValidation: false,
    noSuggestionDiagnostics: syntaxOnly,
  })
}

function normalizeMarkerCode(code) {
  if (!code) return ''
  if (typeof code === 'string' || typeof code === 'number') return String(code)
  if (typeof code === 'object') {
    if (typeof code.value === 'string' || typeof code.value === 'number') return String(code.value)
  }
  return ''
}

function severitySortWeight(severity) {
  const n = Number(severity || 0)
  if (n >= 8) return 0
  if (n >= 4) return 1
  if (n >= 2) return 2
  return 3
}

export function normalizeProblemMarkers(markers = []) {
  return (Array.isArray(markers) ? markers : [])
    .map((marker, index) => ({
      id: `${marker.owner || 'marker'}:${marker.startLineNumber || 1}:${marker.startColumn || 1}:${index}`,
      message: String(marker.message || '').trim() || 'Issue',
      severity: Number(marker.severity || 0) || 0,
      source: String(marker.source || marker.owner || 'diagnostic'),
      code: normalizeMarkerCode(marker.code),
      startLineNumber: Math.max(1, Number(marker.startLineNumber || 1) || 1),
      startColumn: Math.max(1, Number(marker.startColumn || 1) || 1),
      endLineNumber: Math.max(1, Number(marker.endLineNumber || marker.startLineNumber || 1) || 1),
      endColumn: Math.max(1, Number(marker.endColumn || marker.startColumn || 1) || 1),
    }))
    .sort((a, b) => {
      const sev = severitySortWeight(a.severity) - severitySortWeight(b.severity)
      if (sev !== 0) return sev
      if (a.startLineNumber !== b.startLineNumber) return a.startLineNumber - b.startLineNumber
      if (a.startColumn !== b.startColumn) return a.startColumn - b.startColumn
      return a.message.localeCompare(b.message)
    })
}

// isCollapsed(item) leaves a symbol's children out of the rows; each row says whether it has any.
export function flattenOutlineRows(items = [], depth = 0, rows = [], isCollapsed = () => false) {
  for (const item of Array.isArray(items) ? items : []) {
    const hasChildren = Array.isArray(item.children) && item.children.length > 0
    const collapsed = hasChildren && isCollapsed(item)
    rows.push({ ...item, depth, hasChildren, collapsed })
    if (hasChildren && !collapsed) flattenOutlineRows(item.children, depth + 1, rows, isCollapsed)
  }
  return rows
}

// A function's own symbols are its locals, so they start folded under it; a class or module shows its members.
const OUTLINE_FOLDED_KINDS = new Set(['function', 'method', 'constructor', 'getter', 'setter'])
export function outlineStartsFolded(item = {}) {
  return OUTLINE_FOLDED_KINDS.has(String(item.kind || '').toLowerCase())
}

export function outlineContainsId(item = {}, id = '') {
  if (!id) return false
  return (Array.isArray(item.children) ? item.children : []).some((child) => child.id === id || outlineContainsId(child, id))
}

// The user's show or hide choice wins; without one, a symbol folds by its kind unless the cursor is inside it.
export function outlineItemFolded(item = {}, choices = new Map(), activeId = '') {
  if (choices.has(item.id)) return choices.get(item.id)
  return outlineStartsFolded(item) && !outlineContainsId(item, activeId)
}

export function findActiveOutlineSymbolId(items = [], offset = 0) {
  let best = null
  const targetOffset = Math.max(0, Number(offset || 0))

  const visit = (list, depth = 0) => {
    for (const item of Array.isArray(list) ? list : []) {
      if (!item) continue
      const start = Math.max(0, Number(item.rangeStartOffset || 0))
      const end = Math.max(start, Number(item.rangeEndOffset || start))
      if (targetOffset < start || targetOffset > end) continue

      const spanLength = Math.max(1, end - start)
      if (
        !best
        || depth > best.depth
        || (depth === best.depth && spanLength < best.spanLength)
      ) {
        best = { id: item.id, depth, spanLength }
      }

      if (Array.isArray(item.children) && item.children.length > 0) {
        visit(item.children, depth + 1)
      }
    }
  }

  visit(items, 0)
  return best?.id ?? null
}

export function emptyOutlineState() {
  return {
    supported: false,
    available: false,
    loading: false,
    reason: 'idle',
    message: '',
    items: [],
    activeId: null,
  }
}

// TypeScript and language servers may list each level by name. The outline lists it in file order,
// so a symbol sits where it is written.
export function sortOutlineByPosition(items = []) {
  const at = (item) => (Number.isFinite(item.rangeStartOffset) ? item.rangeStartOffset : Number.MAX_SAFE_INTEGER)
  return (Array.isArray(items) ? items : []).filter(Boolean)
    .map((item) => (Array.isArray(item.children) && item.children.length > 0
      ? { ...item, children: sortOutlineByPosition(item.children) }
      : item))
    .sort((a, b) => at(a) - at(b))
}

export function normalizeOutlineState(outline) {
  const base = emptyOutlineState()
  if (!outline || typeof outline !== 'object') return base
  const items = sortOutlineByPosition(outline.items)
  return {
    supported: !!outline.supported,
    available: !!outline.available,
    loading: !!outline.loading,
    reason: outline.reason ? String(outline.reason) : (outline.available ? null : base.reason),
    message: outline.message ? String(outline.message) : '',
    items,
    activeId: outline.activeId ? String(outline.activeId) : null,
  }
}

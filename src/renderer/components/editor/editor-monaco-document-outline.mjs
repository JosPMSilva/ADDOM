import { extractGdscriptSymbols } from '../../../common/editor/gdscript-language.mjs'

const GDSCRIPT_KIND_LABELS = {
  class: 'Class', function: 'Function', method: 'Function', signal: 'Signal', enum: 'Enum', const: 'Const', var: 'Var',
}

export const WAITING_FOR_SYMBOL_PROVIDER = Object.freeze({
  supported: true, available: false, loading: true, reason: 'loading', message: '', items: [],
})

// No language service covers GDScript; its outline is read from the open text.
function readGdscriptOutline(model) {
  const items = []
  const parents = []
  for (const symbol of extractGdscriptSymbols(model.getLinesContent())) {
    const start = { lineNumber: symbol.startLine, column: symbol.startColumn }
    const end = { lineNumber: symbol.endLine, column: model.getLineMaxColumn(symbol.endLine) }
    const item = {
      id: `/${symbol.qualifiedName}:${symbol.startLine}`,
      name: symbol.name, kind: symbol.kind, kindLabel: GDSCRIPT_KIND_LABELS[symbol.kind],
      rangeStartOffset: model.getOffsetAt(start), rangeEndOffset: model.getOffsetAt(end),
      startLineNumber: start.lineNumber, startColumn: start.column,
      endLineNumber: end.lineNumber, endColumn: end.column,
      selectionLineNumber: symbol.startLine, selectionColumn: symbol.nameColumn,
      children: [],
    }
    parents.length = symbol.depth
    ;(parents[symbol.depth - 1]?.children || items).push(item)
    parents[symbol.depth] = item
  }
  return { supported: true, available: true, loading: false, reason: null, message: '', items }
}

// The bundled TypeScript mode registers its document-symbol provider while it sets up, and its
// worker getters reject until that setup has run (monaco-editor esm/vs/languages/features/
// typescript/tsMode.js). The provider registry is the readiness signal: no provider yet means
// the outline waits, and the caller reads again when the registry gains one for this model.
export async function readMonacoDocumentOutline(monaco, model, documentSymbolProviders) {
  const language = model.getLanguageId?.()
  if (language === 'gdscript') return readGdscriptOutline(model)
  const api = monaco.typescript
  const getWorker = language === 'javascript' ? api?.getJavaScriptWorker
    : language === 'typescript' ? api?.getTypeScriptWorker : null
  if (!getWorker || model.isTooLargeForSyncing?.()) return null
  if (!documentSymbolProviders?.has(model)) return WAITING_FOR_SYMBOL_PROVIDER
  try {
    const worker = await (await getWorker())(model.uri)
    const tree = await worker.getNavigationTree(model.uri.toString())
    if (!tree) return null
    const convert = (item, parentId = '') => {
      const spans = item.spans || []
      const start = Math.min(...spans.map((span) => span.start))
      const end = Math.max(...spans.map((span) => span.start + span.length))
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null
      const position = model.getPositionAt(start)
      const selection = model.getPositionAt(item.nameSpan?.start ?? start)
      const endPosition = model.getPositionAt(end)
      const id = `${parentId}/${item.text}:${start}`
      const kindLabels = { alias: 'Import', function: 'Function', method: 'Function', class: 'Class', interface: 'Interface',
        enum: 'Enum', module: 'Module', const: 'Const', let: 'Var', var: 'Var', property: 'Property', getter: 'Property', setter: 'Property', constructor: 'Ctor', type: 'Type' }
      return {
        id, name: item.text, kind: item.kind, kindLabel: kindLabels[item.kind] || 'Symbol',
        rangeStartOffset: start, rangeEndOffset: end,
        startLineNumber: position.lineNumber, startColumn: position.column,
        endLineNumber: endPosition.lineNumber, endColumn: endPosition.column,
        selectionLineNumber: selection.lineNumber, selectionColumn: selection.column,
        children: (item.childItems || []).map((child) => convert(child, id)).filter(Boolean),
      }
    }
    return { supported: true, available: true, loading: false, reason: null, message: '',
      items: (tree.childItems || []).map((item) => convert(item)).filter(Boolean) }
  } catch { return null }
}

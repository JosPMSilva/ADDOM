import { create } from 'zustand'

// Cursor and file-format details for the editor status bar, per tab. Kept apart from the
// panel state so a cursor move re-renders only the status bar.
export const useEditorCursorStatusStore = create((set) => ({
  byTab: {},
  setStatus: (tabId, status) => set((state) => {
    const previous = state.byTab[tabId]
    if (previous && Object.keys(status).every((key) => previous[key] === status[key])) return state
    return { byTab: { ...state.byTab, [tabId]: status } }
  }),
  clearStatus: (tabId) => set((state) => {
    if (!state.byTab[tabId]) return state
    const byTab = { ...state.byTab }
    delete byTab[tabId]
    return { byTab }
  }),
}))

// The live editors of each tab, so status bar choices can act on its model. One tab can show in
// both editor groups; the editor last focused comes first and speaks for the tab.
const liveEditors = new Map()
const liveEditorFor = (tabId) => liveEditors.get(tabId)?.[0] || null

function resolveLanguageName(monaco, languageId) {
  const entry = monaco?.languages?.getLanguages?.().find((language) => language.id === languageId)
  return entry?.aliases?.[0] || languageId || ''
}

/** Reads the status of a Monaco editor's current model, or null without one. */
export function readMonacoCursorStatus(editor, monaco) {
  const model = editor?.getModel?.()
  if (!model) return null
  const position = editor.getPosition?.()
  const options = model.getOptions?.() || {}
  const languageId = model.getLanguageId?.() || ''
  return {
    line: Number(position?.lineNumber) || 1,
    column: Number(position?.column) || 1,
    insertSpaces: options.insertSpaces !== false,
    tabSize: Number(options.tabSize) || 2,
    eol: model.getEOL?.() === '\r\n' ? 'CRLF' : 'LF',
    languageId,
    language: resolveLanguageName(monaco, languageId),
  }
}

/**
 * Publishes a tab's status while its editor lives. Cursor moves are batched to one
 * update per frame; the entry is removed when the editor is disposed.
 */
export function attachMonacoCursorStatus({ editor, monaco, tabId }) {
  const { setStatus, clearStatus } = useEditorCursorStatusStore.getState()
  let frameId = 0
  const publish = () => {
    frameId = 0
    const status = readMonacoCursorStatus(editor, monaco)
    if (status) setStatus(tabId, status)
  }
  const schedule = () => {
    if (frameId || typeof requestAnimationFrame !== 'function') return
    frameId = requestAnimationFrame(publish)
  }
  const entry = { editor, monaco, publish }
  const bringToFront = () => {
    liveEditors.set(tabId, [entry, ...(liveEditors.get(tabId) || []).filter((other) => other !== entry)])
  }
  publish()
  bringToFront()
  const model = editor.getModel?.()
  const disposables = [
    editor.onDidFocusEditorText?.(() => { bringToFront(); publish() }),
    editor.onDidChangeCursorPosition?.(schedule),
    editor.onDidChangeModelLanguage?.(schedule),
    model?.onDidChangeOptions?.(schedule),
    // A paste can change the line endings.
    model?.onDidChangeContent?.(schedule),
  ].filter(Boolean)
  editor.onDidDispose?.(() => {
    if (frameId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameId)
    for (const disposable of disposables) disposable.dispose?.()
    const remaining = (liveEditors.get(tabId) || []).filter((other) => other !== entry)
    if (remaining.length) {
      // The tab's other view stays open: it speaks for the tab now.
      liveEditors.set(tabId, remaining)
      remaining[0].publish()
    } else {
      liveEditors.delete(tabId)
      clearStatus(tabId)
    }
  })
}

/** Languages the editor can highlight, sorted by name, for the language picker. */
export function listEditorLanguages(tabId) {
  const { monaco } = liveEditorFor(tabId) || {}
  const seen = new Set()
  return (monaco?.languages?.getLanguages?.() || [])
    .filter((language) => language?.id && !seen.has(language.id) && seen.add(language.id))
    .map((language) => ({
      id: language.id,
      name: language.aliases?.[0] || language.id,
      extensions: (language.extensions || []).slice(0, 4),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

function runEditorAction(editor, actionId) {
  const action = editor.getAction?.(actionId)
  if (!action) return Promise.resolve(false)
  return Promise.resolve(action.run()).then(() => true)
}

/**
 * Applies a status bar choice to a tab's live editor: indentation, line endings or go to line.
 * Returns false when the tab has no editor.
 */
export async function runEditorStatusCommand(tabId, command, value) {
  const { editor, monaco } = liveEditorFor(tabId) || {}
  const model = editor?.getModel?.()
  if (!model) return false
  if (command === 'indentation') {
    model.updateOptions({ insertSpaces: value?.insertSpaces !== false, tabSize: Number(value?.tabSize) || 4 })
  } else if (command === 'convertIndentation') {
    await runEditorAction(editor, value === 'tabs' ? 'editor.action.indentationToTabs' : 'editor.action.indentationToSpaces')
  } else if (command === 'detectIndentation') {
    await runEditorAction(editor, 'editor.action.detectIndentation')
  } else if (command === 'eol') {
    const sequence = monaco?.editor?.EndOfLineSequence
    if (!sequence) return false
    // pushEOL goes on the undo stack, and the content change marks the file modified.
    model.pushEOL(value === 'CRLF' ? sequence.CRLF : sequence.LF)
  } else if (command === 'gotoLine') {
    editor.focus?.()
    await runEditorAction(editor, 'editor.action.gotoLine')
    return true
  } else {
    return false
  }
  editor.focus?.()
  return true
}

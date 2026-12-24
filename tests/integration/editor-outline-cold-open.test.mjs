import test from 'node:test'
import assert from 'node:assert/strict'
import { attachMonacoAnalysisObservers } from '../../src/renderer/components/editor/editor-monaco-analysis-observers.mjs'

const disposable = () => ({ dispose() {} })
const flush = async () => { for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve)) }

function createModel(languageId) {
  return {
    uri: { toString: () => `file:///project/cold.${languageId === 'typescript' ? 'ts' : 'py'}` },
    getLanguageId: () => languageId,
    getValue: () => 'export function average() {}',
    getPositionAt: (offset) => ({ lineNumber: 1, column: offset + 1 }),
    getOffsetAt: () => 0,
    isTooLargeForSyncing: () => false,
    onDidChangeContent: disposable,
    onDidChangeLanguage: disposable,
  }
}

function createEditor(model) {
  return { getModel: () => model, getPosition: () => null, onDidChangeCursorPosition: disposable, onDidDispose: disposable }
}

// Mirrors the bundled TypeScript mode: setup registers the document-symbol provider (firing the
// registry change synchronously) and only then makes the worker getter resolvable; until then
// the getter rejects with "TypeScript not registered!".
function createTypeScriptRuntime() {
  const listeners = new Set()
  const providers = []
  let ready = false
  const registry = {
    has: (model) => providers.some((provider) => provider.languageId === model.getLanguageId()),
    onDidChange(listener) {
      listeners.add(listener)
      return { dispose: () => listeners.delete(listener) }
    },
  }
  const fire = () => { for (const listener of [...listeners]) listener(providers.length) }
  const worker = { getNavigationTree: async () => ({ text: '<global>', childItems: [
    { text: 'average', kind: 'function', spans: [{ start: 0, length: 28 }], nameSpan: { start: 16, length: 7 } },
  ] }) }
  const monaco = {
    editor: { getModelMarkers: () => [], setModelMarkers() {}, onDidChangeMarkers: disposable },
    typescript: {
      getTypeScriptWorker: async () => {
        if (!ready) throw 'TypeScript not registered!'
        return async () => worker
      },
    },
  }
  return {
    monaco,
    registry,
    listenerCount: () => listeners.size,
    registerOtherLanguage() { providers.push({ languageId: 'css' }); fire() },
    finishSetup() { providers.push({ languageId: 'typescript' }); fire(); ready = true },
  }
}

function attach(runtime, model) {
  const states = []
  attachMonacoAnalysisObservers({
    editor: createEditor(model), monaco: runtime.monaco, model, documentSymbolProviders: runtime.registry,
    projectFolder: '', tabFilePath: 'cold.ts', tabLanguage: model.getLanguageId(),
    createInlineProviderDisposable: disposable, onOutlineChange: (state) => states.push(state),
  })
  return states
}

test('cold open: outline arrives once the TypeScript setup finishes after the reader started', async () => {
  const runtime = createTypeScriptRuntime()
  const states = attach(runtime, createModel('typescript'))
  await flush()
  assert.equal(states.at(-1).loading, true, 'outline waits while no symbol provider exists')
  assert.notEqual(states.at(-1).reason, 'service_unavailable')

  runtime.registerOtherLanguage()
  await flush()
  assert.equal(states.at(-1).loading, true, 'another language registering does not end the wait')

  runtime.finishSetup()
  await flush()
  const last = states.at(-1)
  assert.equal(last.available, true)
  assert.equal(last.loading, false)
  assert.deepEqual(last.items.map((item) => item.name), ['average'])
  assert.equal(last.items[0].selectionColumn, 17)
  assert.equal(runtime.listenerCount(), 0, 'the registry listener is dropped once the provider exists')
})

test('cold open: a language with no symbol provider ends unavailable, not pending', async () => {
  const runtime = createTypeScriptRuntime()
  const states = attach(runtime, createModel('python'))
  await flush()
  assert.equal(states.at(-1).loading, false)
  assert.equal(states.at(-1).available, false)
  assert.equal(states.at(-1).reason, 'service_unavailable')
})

test('a file open in both editor groups keeps its outline, problems and status until its last view closes', async () => {
  const { attachMonacoCursorStatus, runEditorStatusCommand, useEditorCursorStatusStore } = await import('../../src/renderer/components/editor/editor-cursor-status.mjs')
  const runtime = createTypeScriptRuntime()
  runtime.finishSetup()
  const model = { ...createModel('typescript'), uri: { toString: () => 'file:///project/shared.ts' }, updateOptions() {}, getEOL: () => '\n', getOptions: () => ({ insertSpaces: true, tabSize: 2 }), onDidChangeOptions: disposable }
  const outlines = [], problems = []
  const views = [0, 1].map(() => {
    const view = { disposeListeners: [], focusListeners: [], focused: 0 }
    view.editor = { ...createEditor(model), getPosition: () => ({ lineNumber: 1, column: 1 }),
      onDidDispose: (listener) => { view.disposeListeners.push(listener); return disposable() },
      onDidFocusEditorText: (listener) => { view.focusListeners.push(listener); return disposable() },
      onDidChangeModelLanguage: disposable, getAction: () => null, focus: () => { view.focused += 1 } }
    attachMonacoAnalysisObservers({ editor: view.editor, monaco: runtime.monaco, model, documentSymbolProviders: runtime.registry,
      projectFolder: '', tabFilePath: 'cold.ts', tabLanguage: 'typescript', createInlineProviderDisposable: disposable,
      onOutlineChange: (state) => outlines.push(state), onProblemsChange: (rows) => problems.push(rows) })
    attachMonacoCursorStatus({ editor: view.editor, monaco: { languages: { getLanguages: () => [] } }, tabId: 'tab-a' })
    return view
  })
  await flush()
  // The status bar acts on the view last focused.
  views[0].focusListeners.forEach((listener) => listener())
  await runEditorStatusCommand('tab-a', 'indentation', { insertSpaces: true, tabSize: 4 }).catch(() => {})
  assert.equal(views[0].focused, 1)
  assert.equal(views[1].focused, 0)

  const emptied = () => outlines.at(-1)?.reason === 'idle' && problems.at(-1)?.length === 0
  views[1].disposeListeners.forEach((listener) => listener())
  assert.equal(emptied(), false, 'closing one view keeps the file state')
  assert.ok(useEditorCursorStatusStore.getState().byTab['tab-a'], 'the other view still speaks for the tab')
  views[0].disposeListeners.forEach((listener) => listener())
  assert.equal(emptied(), true, 'the last view clears it')
  assert.equal(useEditorCursorStatusStore.getState().byTab['tab-a'], undefined)
})

import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let disposeInlineCompletionsNoop = null
let registerInlineCompletionProvider = null

before(async () => {
  const [mod, inline] = await Promise.all([
    ssrLoadRendererModule('/components/editor/editor-monaco-mount-helpers.mjs'),
    ssrLoadRendererModule('/components/editor/editor-monaco-inline-completions.mjs'),
  ])
  disposeInlineCompletionsNoop = inline?.disposeInlineCompletionsNoop || null
  registerInlineCompletionProvider = mod?.registerInlineCompletionProvider || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('inline completion provider implements Monaco disposeInlineCompletions contract', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/editor/editor-monaco-inline-completions.mjs'),
    'utf8',
  )
  assert.match(source, /disposeInlineCompletions\s*:/)
  assert.equal(typeof disposeInlineCompletionsNoop, 'function')
  assert.doesNotThrow(() => disposeInlineCompletionsNoop({ items: [] }, 'accept'))
})

test('a pane answers inline completions only for its own model, and one pane per shared file', async () => {
  const providers = []
  const monaco = { languages: { registerInlineCompletionsProvider: (_language, provider) => {
    providers.push(provider)
    return { dispose: () => providers.splice(providers.indexOf(provider), 1) }
  } } }
  const fakeModel = (uri) => ({ uri, getLanguageId: () => 'javascript', getValue: () => 'const a = 1', getOffsetAt: () => 5 })
  const ref = (current) => ({ current })
  const register = (model) => registerInlineCompletionProvider({ monaco, model, tabFilePath: String(model.uri), tabLanguage: 'javascript',
    projectFolderRef: ref('/project'), providerIdRef: ref('openai'), modelIdRef: ref('gpt-test'), inlineCompletionEnabledRef: ref(true) })
  const calls = []
  globalThis.window = { addom: { editor: { requestInlineCompletion: async (payload) => { calls.push(payload.filePath); return { ok: true, available: false } } } } }
  try {
    const a = fakeModel('file:///a.js'), b = fakeModel('file:///b.js')
    const first = register(a), second = register(b), sameFile = register(a)
    for (const provider of [...providers]) await provider.provideInlineCompletions(b, { lineNumber: 1, column: 6 }, {}, {})
    // Only the provider registered for b may build a request while b is typed in.
    assert.deepEqual(calls, ['file:///b.js'])
    first.dispose()
    // With the first pane gone, the other pane on the same file answers for it.
    const before = calls.length
    for (const provider of [...providers]) await provider.provideInlineCompletions(a, { lineNumber: 1, column: 6 }, {}, {})
    assert.deepEqual(calls.slice(before), ['file:///a.js'])
    second.dispose(); sameFile.dispose()
  } finally {
    delete globalThis.window
  }
})

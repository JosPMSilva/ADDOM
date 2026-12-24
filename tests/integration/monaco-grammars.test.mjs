import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { compile } from 'monaco-editor/editor/standalone/common/monarch/monarchCompile.js'
import { CUSTOM_MONACO_LANGUAGE_IDS } from '../../src/common/editor/file-languages.mjs'
import { buildGrammarTable, keepTabsInMakefiles } from '../../src/renderer/monaco-grammars/index.mjs'

// Monaco's HTML grammar imports the editor, which needs a DOM. Its definition is plain data.
async function loadMonacoHtmlGrammar() {
  const file = path.resolve('node_modules/monaco-editor/esm/vs/languages/definitions/html/html.js')
  const source = fs.readFileSync(file, 'utf8').replace(
    /^import .*editor\.api.*$/m,
    'const languages = { IndentAction: { Indent: 1, IndentOutdent: 2 } };',
  )
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
}

describe('monaco grammars', () => {
  test('every custom language has a grammar that compiles', async () => {
    const html = await loadMonacoHtmlGrammar()
    const table = buildGrammarTable({ htmlConf: html.conf, htmlLanguage: html.language })
    const entries = new Map(table.map((entry) => [entry.id, entry]))
    for (const id of CUSTOM_MONACO_LANGUAGE_IDS) {
      const entry = entries.get(id)
      assert.ok(entry?.language, id)
      assert.doesNotThrow(() => compile(id, entry.language), id)
    }
  })

  test('Makefiles keep real tabs when Monaco re-detects indentation', () => {
    let createModel = null
    keepTabsInMakefiles({
      editor: {
        onDidCreateModel: (listener) => { createModel = listener },
        onDidChangeModelLanguage: () => {},
      },
    })
    const listeners = []
    const options = { insertSpaces: true, tabSize: 2 }
    const model = {
      getLanguageId: () => 'makefile',
      getOptions: () => options,
      onDidChangeOptions: (listener) => listeners.push(listener),
      updateOptions: (next) => Object.assign(options, next),
    }
    createModel(model)
    assert.deepEqual(options, { insertSpaces: false, tabSize: 4 })

    Object.assign(options, { insertSpaces: true, tabSize: 2 })
    listeners.forEach((listener) => listener())
    assert.deepEqual(options, { insertSpaces: false, tabSize: 4 })
  })
})

/**
 * monaco-setup.js
 *
 * Configures Monaco Editor to use self-contained ESM workers bundled by Vite,
 * bypassing the CDN AMD loader entirely. This is required when a Content Security
 * Policy blocks external scripts (which is always the case in ADDOM's Electron app).
 *
 * Imported by each lazy editor surface before any @monaco-editor/react component renders.
 * ESM evaluates this shared setup once; chat startup does not load the editor runtime.
 *
 * How it works:
 *   1. Import the full monaco-editor ESM package — Vite bundles it locally.
 *   2. Set window.MonacoEnvironment.getWorker() to return the correct Web Worker
 *      for each language service. Workers are also bundled by Vite as separate
 *      chunks via ?worker imports.
 *   3. Call loader.config({ monaco }) so @monaco-editor/react skips its CDN fetch
 *      and uses our pre-loaded instance.
 */

import * as monaco from 'monaco-editor'
import { loader } from '@monaco-editor/react'
import { StandaloneServices } from 'monaco-editor/editor/standalone/browser/standaloneServices.js'
import { ILanguageFeaturesService } from 'monaco-editor/editor/common/services/languageFeatures.js'

import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'

import { conf as htmlConf, language as htmlLanguage } from 'monaco-editor/languages/definitions/html/html.js'

import { configureDiagnostics } from './monaco-diagnostics-setup.mjs'
import { registerMonacoGrammars } from './monaco-grammars/index.mjs'

/**
 * Monaco's document-symbol provider registry (internal API, not in monaco.d.ts; the same
 * registry Monaco's own outline and sticky scroll read). Call it after an editor exists so the
 * standalone services are initialized with the editor's overrides.
 */
export function getMonacoDocumentSymbolProviders() {
  return StandaloneServices.get(ILanguageFeaturesService).documentSymbolProvider
}

window.MonacoEnvironment = {
  getWorker(_moduleId, label) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  },
}

loader.config({ monaco })
configureDiagnostics(monaco)
registerMonacoGrammars(monaco, { htmlConf, htmlLanguage })
loader.init().catch(() => {})

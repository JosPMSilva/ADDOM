import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEditorSetupHints, buildLocalizedEditorServiceNotice } from '../../src/renderer/components/editor/editor-setup-hints.mjs'
import { applyEditorServiceDiagnosticPolicy } from '../../src/renderer/components/editor/editor-monaco-helpers.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
const t = createRendererTranslator({ locale: 'en', namespaces: ['core'] })

test('a plain JS project has no setup cards for undeclared Biome or ESLint', () => {
  const hints = buildEditorSetupHints({ capabilities: {
    formatting: { available: false, source: 'biome', reason: 'real_provider_missing', message: 'Formatting requires a project Biome config.' },
    codeActions: { available: false, source: 'syntax-only', reason: 'real_provider_missing', message: 'Code actions require a project-configured ESLint provider.' },
  } })
  assert.deepEqual(hints, [])
  assert.equal(buildEditorSetupHints({ capabilities: { formatting: {
    available: false, source: 'biome', reason: 'biome_not_installed', message: 'Project-configured Biome formatter is unavailable.',
  } } }).length, 1)
})
test('missing external tsserver yields a quiet bundled-feature notice while degraded providers remain visible', () => {
  const serviceState = { document: { language: 'javascript' }, health: { status: 'unavailable', providers: [{ id: 'tsserver', status: 'unavailable' }] } }
  const notice = buildLocalizedEditorServiceNotice({ t, serviceState })
  assert.equal(notice.quiet, true)
  assert.match(notice.text, /Bundled editor features/)
  const failed = buildLocalizedEditorServiceNotice({ t, serviceState: { ...serviceState, health: { providers: [{ id: 'tsserver', status: 'degraded' }] } } })
  assert.match(failed.text, /having problems/)
  assert.notEqual(failed.quiet, true)
})
test('current Monaco TypeScript namespace receives project diagnostic ownership changes', () => {
  let options
  applyEditorServiceDiagnosticPolicy({ typescript: { javascriptDefaults: { setDiagnosticsOptions(value) { options = value } } } }, 'javascript', 'provider')
  assert.equal(options?.noSemanticValidation, true)
})

test('optional missing tools do not produce a generic fallback warning', () => {
  const optionalUnavailableProviderIds = new Set(['biome', 'eslint-project-config'])
  const serviceState = { health: { status: 'unavailable', providers: [{ id: 'biome', status: 'unavailable' }] } }
  assert.equal(buildLocalizedEditorServiceNotice({ t, serviceState, optionalUnavailableProviderIds }), null)
  const degraded = { health: { status: 'degraded', providers: [{ id: 'biome', status: 'degraded' }] } }
  assert.match(buildLocalizedEditorServiceNotice({ t, serviceState: degraded, optionalUnavailableProviderIds }).text, /having problems/)
})

test('a real provider failure takes precedence over a bundled-feature notice', () => {
  const notice = buildLocalizedEditorServiceNotice({ t, serviceState: {
    document: { language: 'typescript' }, health: { providers: [
      { id: 'tsserver', status: 'unavailable' }, { id: 'eslint-project-config', status: 'degraded' },
    ] },
  } })
  assert.match(notice.text, /ESLint is having problems/)
  assert.notEqual(notice.quiet, true)
})

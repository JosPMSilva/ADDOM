import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import rendererI18n, { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import { createRendererTranslator, RENDERER_I18N_RESOURCES } from '../../src/renderer/i18n/index.mjs'

const keys = ['core:editor.diagnostics.problems.errorCount', 'core:editor.diagnostics.problems.warningCount',
  'core:editor.diagnostics.outline.symbolCount', 'core:editor.tabBar.problemSummaryTitle',
  'settings:blocks.moaAgents.templateGallery.searchResults',
  'core:executionStream.showEarlier', 'core:chat.fileChanges.preview.collapsedRegions',
  'core:chat.fileChanges.dialogs.undoAll.message', 'core:chat.fileChanges.dialogs.deleteAll.message']

test('all locale total labels render without caller-supplied English plural suffixes', () => {
  for (const locale of Object.keys(RENDERER_I18N_RESOURCES)) {
    const t = createRendererTranslator({ locale })
    for (const key of keys) for (const total of [0, 1, 2, 5, 21]) {
      const text = t(key, { total, count: total, error: 2, warning: 3, info: 4, query: 'needle', categorySuffix: '' })
      assert.doesNotMatch(text, /\{\{|\}\}|core:|settings:/, locale + ' ' + key)
      assert.ok(text.includes(String(total)), locale + ' ' + key)
    }
  }
})

test('reviewed older English variants are localized and thread nouns use actual plural rules', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  for (const locale of ['de', 'es', 'fr', 'it', 'nl', 'pt-BR']) {
    const t = createRendererTranslator({ locale })
    assert.doesNotMatch(t('core:chat.composer.placeholder.selectThread'), /Select or create/, locale)
    const fixedT = rendererI18n.getFixedT(locale)
    assert.notEqual(fixedT('core:projectEntry.recentProjects.threadCount', { count: 1 }).replace('1', ''),
      fixedT('core:projectEntry.recentProjects.threadCount', { count: 2 }).replace('2', ''), locale)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import i18n, { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'

test('terminal totals use the active locale plural rules without an English suffix', async () => {
  for (const [locale, count, expected] of [
    ['en', 1, '1 terminal'], ['en', 2, '2 terminals'],
    ['pt-BR', 1, '1 terminal'], ['pt-BR', 2, '2 terminais'],
    ['pl', 2, '2 terminale'], ['pl', 5, '5 terminali'],
  ]) {
    await initializeRendererI18n({ uiLocale: locale })
    assert.equal(i18n.t('core:terminal.globalIndicator.terminalCount', { count }), expected)
  }
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    await initializeRendererI18n({ uiLocale: locale })
    const label = i18n.t('core:terminal.globalIndicator.terminalCount', { count: 2 })
    assert.doesNotMatch(label, /\{count|\{\{|terminalCount/)
  }
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('replaced labels are absent from every locale catalog', () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const core = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8'))
    assert.equal(core.agentNavigator.sectionDone, undefined)
    assert.equal(core.editor.panel.discard, undefined)
    assert.equal(core.editor.panel.closeDirty.confirm, undefined)
  }
})

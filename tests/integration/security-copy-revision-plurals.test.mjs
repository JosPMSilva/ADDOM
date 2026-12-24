import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

test('Safety keeps no repeated mode rule block in any locale', () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const data = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/settings.json`, 'utf8'))
    assert.equal(data.blocks.commandSafety.modeEffect, undefined, 'the repeated rule block is obsolete: '+locale)
  }
})

test('revision counts use complete words and correct Polish and Ukrainian plural branches', () => {
  const expected = {
    en: ['1 revision', '2 revisions', '5 revisions'],
    'pt-BR': ['1 revisão', '2 revisões', '5 revisões'],
    pl: ['1 rewizja', '2 rewizje', '5 rewizji'],
    uk: ['1 ревізія', '2 ревізії', '5 ревізій'],
  }
  for (const [locale, values] of Object.entries(expected)) {
    const t = createRendererTranslator({ locale })
    for (const [index, count] of [1,2,5].entries()) assert.equal(t('core:artifacts.revisionCount', { count }), values[index], locale)
  }
})

test('Full access helper names the outside-delete exception instead of promising blanket approval', () => {
  const en = createRendererTranslator({ locale: 'en' })('core:chat.permissionMode.helpers.fullAccess')
  const pt = createRendererTranslator({ locale: 'pt-BR' })('core:chat.permissionMode.helpers.fullAccess')
  assert.match(en, /Deleting or moving outside the project still asks/)
  assert.doesNotMatch(en, /without approval/)
  assert.match(pt, /fora do projeto/)
})

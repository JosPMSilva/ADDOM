import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const localesDir = path.resolve('src/renderer/i18n/locales')

test('the role-template prompt never reuses the word for an AI model', () => {
  // In fr, it and pt-BR the usual word for "template" is also the word for "model", so
  // "start from a model" next to each role's provider/model line reads as choosing an AI model.
  for (const locale of fs.readdirSync(localesDir)) {
    if (locale === 'en-XA') continue
    const core = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8'))
    const starter = String(core.agentSetup?.starter || '')
    const model = String(core.uiLabels?.model || '').trim()
    assert.ok(starter, `${locale} agentSetup.starter`)
    assert.ok(model, `${locale} uiLabels.model`)
    assert.ok(!starter.toLocaleLowerCase(locale).includes(model.toLocaleLowerCase(locale)), `${locale}: "${starter}" contains "${model}"`)
  }
})

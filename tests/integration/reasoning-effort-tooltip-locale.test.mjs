import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const localesDir = path.resolve('src/renderer/i18n/locales')

test('the reasoning-effort tooltip names the model in each locale\'s own word', () => {
  // The shipped translations had left "model" and "reasoning" in English ("le model", "model が", "cuánto reasoning").
  for (const locale of fs.readdirSync(localesDir)) {
    if (locale === 'en' || locale === 'en-XA') continue
    const core = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8'))
    const title = String(core.chat.controlRail.reasoningEffort.buttonTitle || '')
    const model = String(core.uiLabels.model || '').toLocaleLowerCase(locale)
    const lowered = title.toLocaleLowerCase(locale)
    assert.match(title, /\{\{value\}\}/u, `${locale} keeps the value placeholder`)
    assert.ok(lowered.includes(model), `${locale}: "${title}" should use "${model}"`)
    assert.doesNotMatch(title, /\breasoning\b/iu, `${locale}: English "reasoning" in "${title}"`)
    if (model !== 'model') assert.doesNotMatch(title, /(?<![\p{L}])model(?![\p{L}])/iu, `${locale}: English "model" in "${title}"`)
  }
})

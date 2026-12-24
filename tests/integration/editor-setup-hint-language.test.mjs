import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const localesRoot = path.resolve('src/renderer/i18n/locales')
const messagePaths = [
  ['editor', 'diagnostics', 'outline', 'messages', 'realProviderMissing'],
  ['editor', 'diagnostics', 'outline', 'messages', 'providerDegraded'],
  ['editor', 'diagnostics', 'setupHints', 'messages', 'formatting', 'realProviderMissing'],
  ['editor', 'diagnostics', 'setupHints', 'messages', 'formatting', 'providerDegraded'],
  ['editor', 'diagnostics', 'setupHints', 'messages', 'codeActions', 'realProviderMissing'],
  ['editor', 'diagnostics', 'setupHints', 'messages', 'codeActions', 'providerDegraded'],
  ['editor', 'panel', 'serviceNotice', 'providerDegraded'],
]

test('editor setup notices omit the retired English jargon in every locale', () => {
  const locales = fs.readdirSync(localesRoot).filter((locale) => (
    fs.existsSync(path.join(localesRoot, locale, 'core.json'))
  ))

  for (const locale of locales) {
    const messages = JSON.parse(fs.readFileSync(path.join(localesRoot, locale, 'core.json'), 'utf8'))
    for (const messagePath of messagePaths) {
      const value = messagePath.reduce((node, key) => node?.[key], messages)
      assert.equal(typeof value, 'string', `${locale}: ${messagePath.join('.')}`)
      assert.doesNotMatch(value, /\breal provider\b|\bdegraded\b/i, `${locale}: ${messagePath.join('.')}`)
      if (value.includes('{{providerLabel}}')) {
        assert.equal((value.match(/\{\{providerLabel\}\}/gu) || []).length, 1, `${locale}: provider placeholder`)
      }
    }
  }
})

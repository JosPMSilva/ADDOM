import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

// When the composer placeholder names a key, it is the one the Send button names.
test('Send button key name matches the composer placeholder in every locale', () => {
  const failures = []
  for (const locale of fs.readdirSync('src/renderer/i18n/locales').filter((value) => value !== 'en-XA')) {
    const chat = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8')).chat
    const key = chat.controlRail.sendEnter.match(/[(（]([^)）]+)[)）]/)?.[1]
    const placeholder = chat.composer.placeholder.execute
    if (!key || (/[(（]/.test(placeholder) && !placeholder.includes(key))) failures.push(`${locale}: ${chat.controlRail.sendEnter}`)
  }
  assert.deepEqual(failures, [])
})

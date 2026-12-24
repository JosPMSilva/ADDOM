import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const readSource = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')

test('conversation export and import speak of conversations and files', () => {
  const dir = path.join(repoRoot, 'src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'settings.json')
    if (!fs.existsSync(file) || locale === 'en-XA') continue
    const data = JSON.parse(fs.readFileSync(file, 'utf8')).blocks.dataReset
    const chooseFile = JSON.parse(fs.readFileSync(path.join(dir, locale, 'core.json'), 'utf8')).threadTransfer.chooseFile
    const texts = [data.migrationTitle, data.migrationDescription, data.exportShort, data.importShort,
      data.importThread.title, data.importThread.description, data.importThread.fieldLabel, data.importThread.confirm, chooseFile]
    for (const text of texts) {
      assert.doesNotMatch(text, /\bthread\b|payload|JSON|\bchats?\b|Nutzlast|charge utile/i, `${locale}: ${text}`)
    }
  }
  assert.match(readSource('src/renderer/components/settings/SettingsImportThreadModal.jsx'), /rows=\{6\}/)
})

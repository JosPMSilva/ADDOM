import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const readSource = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')

test('appearance rows show a status badge only when it adds to the highlighted option', () => {
  for (const file of ['SettingsAccentBlock', 'SettingsBackgroundToneBlock', 'SettingsSyntaxSchemeBlock', 'SettingsAppearanceModeBlock']) {
    const source = readSource(`src/renderer/components/settings/${file}.jsx`)
    assert.doesNotMatch(source, /\.selected'|Selected \{\{name\}\}/, file)
  }
  const mode = readSource('src/renderer/components/settings/SettingsAppearanceModeBlock.jsx')
  // System and Scheduled still say which theme is in use now.
  assert.match(mode, /systemResolved' : 'scheduledResolved'/)
  assert.match(mode, /resolvedLabel,\s*\}\)\s*: null\}/)
  assert.match(readSource('src/renderer/components/settings/SettingsCustomColorsBlock.jsx'), /customColors\.customized/)

  const dir = path.join(repoRoot, 'src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'settings.json')
    if (!fs.existsSync(file)) continue
    const blocks = JSON.parse(fs.readFileSync(file, 'utf8')).blocks
    for (const block of ['accent', 'backgroundTone', 'syntaxScheme', 'appearanceMode']) {
      assert.equal(blocks[block].selected, undefined, `${locale}: blocks.${block}.selected`)
    }
  }
})

test('custom colors show a contrast badge only for changed or low-contrast colors', () => {
  const source = readSource('src/renderer/components/settings/SettingsCustomColorsBlock.jsx')
  assert.match(source, /ratio != null && \(overridden \|\| ratio < 4\.5\) \? <ContrastBadge/)
})

test('the custom color count is a real plural in every locale', () => {
  const dir = path.join(repoRoot, 'src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'settings.json')
    if (!fs.existsSync(file) || locale === 'en-XA') continue
    const text = JSON.parse(fs.readFileSync(file, 'utf8')).blocks.customColors.customized
    assert.match(text, /^\{count, plural, .*other \{[^}]*#[^}]*\}\}$/, `${locale}: ${text}`)
    assert.doesNotMatch(text, /\(s\)|\{\{count\}\}/, `${locale}: ${text}`)
  }
})

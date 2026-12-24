import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

const LOCALES_ROOT = path.resolve('src/renderer/i18n/locales')

function read(locale, ns) {
  return JSON.parse(fs.readFileSync(path.join(LOCALES_ROOT, locale, `${ns}.json`), 'utf8'))
}

function get(source, keyPath) {
  return keyPath.split('.').reduce((acc, key) => acc?.[key], source)
}

// Machine-translation errors found in a review of the app. Each entry pins the wrong rendering so
// it cannot silently return in a later locale refresh.
const FORBIDDEN = [
  { locale: 'de', ns: 'settings', key: 'blocks.about.title', wrong: /^Um$/ },
  { locale: 'de', ns: 'settings', key: 'sections.general.about.title', wrong: /^Um$/ },
  { locale: 'ja', ns: 'settings', key: 'blocks.about.title', wrong: /^について$/ },
  { locale: 'it', ns: 'settings', key: 'blocks.about.title', wrong: /^Di$/ },
  { locale: 'ko', ns: 'settings', key: 'blocks.about.title', wrong: /^에 대한$/ },
  { locale: 'uk', ns: 'settings', key: 'blocks.about.title', wrong: /^про$/ },
  { locale: 'de', ns: 'core', key: 'chat.contextMeter.title.limitUnavailable', wrong: /diesen Modell/ },
  { locale: 'ja', ns: 'core', key: 'sourceControl.summary.chips.conflicts', wrong: /紛争/ },
  { locale: 'de', ns: 'core', key: 'threadDrawer.renameTitle', wrong: /Benennen Sie/ },
]

test('known locale mistranslations stay fixed', () => {
  for (const { locale, ns, key, wrong } of FORBIDDEN) {
    const value = get(read(locale, ns), key)
    assert.equal(typeof value, 'string', `${locale}:${ns}:${key}`)
    assert.doesNotMatch(value, wrong, `${locale}:${ns}:${key} = ${value}`)
  }
})

test('composer placeholders keep the Enter key name instead of translating it as a verb', () => {
  // "Enter to send" was rendered as "type/insert to send" in several locales.
  const verbForms = /\((?:Zum Senden eingeben|Eingeben zum Senden|Eingabe zum Senden|Entrez pour|Insira para|Digite para|Inserisci per|voer in om|Wpisz, aby|Wprowadź, aby|Göndermek için girin|Введіть, щоб|Nhập để gửi|Masuk untuk)/i
  for (const locale of fs.readdirSync(LOCALES_ROOT)) {
    const placeholders = get(read(locale, 'core'), 'chat.composer.placeholder') || {}
    for (const [mode, value] of Object.entries(placeholders)) {
      assert.doesNotMatch(String(value), verbForms, `${locale} ${mode}: ${value}`)
    }
  }
})

test('source control summary labels are stored in display case, not lowercased at render time', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/source-control-panel-parts.jsx'), 'utf8')
  assert.doesNotMatch(source, /count\.label\.toLowerCase\(\)/)
  assert.equal(get(read('de', 'core'), 'sourceControl.summary.chips.conflicts'), 'Konflikte')
  assert.equal(get(read('en', 'core'), 'sourceControl.summary.chips.conflicts'), 'conflicts')
})

test('Portuguese chat copy uses the Enter key, turns and remaining context correctly', () => {
  const core = read('pt-BR', 'core')
  assert.equal(core.chat.controlRail.sendEnter, 'Enviar (Enter)')
  assert.equal(core.chat.contextMeter.values.left, 'restante')
  assert.equal(core.chat.contextMeter.values.notAvailable, 'N/D')
  assert.equal(core.chat.contextMeter.metrics.usedEstimated, 'Uso da conversa (estimado)')
  assert.equal(core.chat.contextMeter.metrics.turn, 'Último turno')
  assert.doesNotMatch(JSON.stringify(core.chat.contextMeter), /Contexto esquerdo|Última volta|Última curva|conversa occ\.|Husa\.|n \/ D/)
})

test('Portuguese mode explanations use the same names as their controls', () => {
  const t = createRendererTranslator({ locale: 'pt-BR' })
  for (const key of ['toolsUnavailable', 'toolsUnverified']) {
    assert.match(t(`core:contextSafety.${key}`), /modo Execute/)
    assert.doesNotMatch(t(`core:contextSafety.${key}`), /modo Executar/)
  }
})

test('new default conversation titles use localized names rather than English thread', () => {
  for (const locale of fs.readdirSync(LOCALES_ROOT).filter((code) => !['en', 'en-XA'].includes(code))) {
    const value = read(locale, 'core').threadDrawer.defaultTitle
    assert.equal(typeof value, 'string', locale)
    assert.doesNotMatch(value, /thread/i, `${locale}: ${value}`)
  }
  assert.equal(read('it', 'core').threadDrawer.defaultTitle, 'Nuova conversazione')
})

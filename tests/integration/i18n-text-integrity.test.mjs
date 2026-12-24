import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const LOCALES_ROOT = path.resolve('src/renderer/i18n/locales')
const COMPONENTS_ROOT = path.resolve('src/renderer/components')
const NAMESPACES = ['core', 'settings']

function read(locale, ns) {
  return JSON.parse(fs.readFileSync(path.join(LOCALES_ROOT, locale, `${ns}.json`), 'utf8'))
}

function get(source, keyPath) {
  return keyPath.split('.').reduce((acc, key) => acc?.[key], source)
}

function flatten(source, prefix = '') {
  return Object.entries(source).flatMap(([key, value]) => (
    value && typeof value === 'object' ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, String(value)]]
  ))
}

const countMarks = (text) => (text.match(/\?/g) || []).length
// A plural message repeats its sentence once per plural form, and languages have different numbers
// of forms, so a message is judged by its most-marked form rather than by its total.
const questionMarks = (text) => {
  const forms = [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1])
  return forms.length > 0 ? Math.max(...forms.map(countMarks)) : countMarks(text)
}
// Translations that ask a question where the English source does not.
const REAL_QUESTIONS = new Set(['core:chat.threadModals.clear.deleteMessage'])

test('no translation has a letter lost as a question mark', () => {
  // A lossy save once turned letters such as ń, ę, ı, ç, ộ and à into "?".
  const locales = fs.readdirSync(LOCALES_ROOT).filter((locale) => !['en', 'en-XA'].includes(locale))
  const damaged = []
  for (const ns of NAMESPACES) {
    const english = Object.fromEntries(flatten(read('en', ns)))
    for (const locale of locales) {
      for (const [key, value] of flatten(read(locale, ns))) {
        if (!(key in english) || REAL_QUESTIONS.has(`${ns}:${key}`)) continue
        if (questionMarks(value) > questionMarks(english[key])) damaged.push(`${locale}:${ns}:${key} = ${value}`)
      }
    }
  }
  assert.deepEqual(damaged, [])
})

test('Portuguese text does not mix in untranslated English nouns', () => {
  const english = /\b(API keys?|providers?|memory|artifacts?|workspace|model)\b/i
  const mixed = NAMESPACES.flatMap((ns) => flatten(read('pt-BR', ns))
    .filter(([, value]) => english.test(value.replace(/\{\{\w+\}\}|\[\[[\w:]+\]\]/g, '')))
    .map(([key, value]) => `${ns}:${key} = ${value}`))
  assert.deepEqual(mixed, [])
})

test('the Agents label reads the same everywhere in a language', () => {
  // The chat rail once read "dominion representative" (ko) and "dealer" (zh-CN, vi) for Agents.
  const keys = flatten(read('en', 'core')).filter(([, value]) => value === 'Agents').map(([key]) => key)
  assert.ok(keys.includes('chat.controlRail.agents'))
  for (const locale of fs.readdirSync(LOCALES_ROOT).filter((name) => name !== 'en-XA')) {
    const core = read(locale, 'core')
    assert.equal(new Set(keys.map((key) => get(core, key))).size, 1, `${locale}: ${keys.map((key) => get(core, key)).join(', ')}`)
  }
})

test('every command palette command has a translated title', () => {
  const sources = fs.readdirSync(COMPONENTS_ROOT)
    .filter((name) => /^CommandPalette.*\.jsx$|^command-palette.*\.mjs$/.test(name))
    .map((name) => fs.readFileSync(path.join(COMPONENTS_ROOT, name), 'utf8'))
    .join('\n')
  const ids = [...new Set([...sources.matchAll(/\bid:\s*'([\w.-]+)'/g)].map((match) => match[1]))]
  assert.ok(ids.includes('chat.openTerminal'))
  for (const locale of fs.readdirSync(LOCALES_ROOT)) {
    const commands = read(locale, 'core').commandPalette.commands
    const missing = ids.filter((id) => !get(commands, `${id}.title`) && !get(commands, `${id}.expandTitle`))
    assert.deepEqual(missing, [], locale)
  }
})

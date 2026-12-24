import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveSpellingLanguages, updateSpellingLanguages } from '../../src/main/spelling-languages.mjs'

const available = ['de-DE', 'en-GB', 'en-US', 'es-ES', 'pt-BR', 'pt-PT']

test('the message box is checked in the language of the app and in those of the system', () => {
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'en', systemLanguages: ['pt-PT'], available }), ['en-US', 'pt-PT'])
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'pt-PT', systemLanguages: ['pt-PT', 'en-GB'], available }), ['pt-PT', 'en-GB'])
})

test('a language without a region takes the region the system uses', () => {
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'en', systemLanguages: ['en-GB'], available }), ['en-GB'])
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'de', systemLanguages: [], available }), ['de-DE'])
})

test('a language with no dictionary is left out', () => {
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'ja', systemLanguages: ['ja-JP', 'es-ES'], available }), ['es-ES'])
  assert.deepEqual(resolveSpellingLanguages({ uiLocale: 'ja', systemLanguages: [], available }), [])
})

test('the session is not read before the app is ready', async () => {
  let markReady
  const ready = new Promise((resolve) => { markReady = resolve })
  let isReady = false
  const applied = []
  const update = updateSpellingLanguages({
    whenReady: () => ready,
    readSession: () => {
      assert.ok(isReady, 'Session can only be received when app is ready')
      return 'default session'
    },
    apply: (session) => applied.push(session),
  })
  assert.deepEqual(applied, [])
  isReady = true
  markReady()
  await update
  assert.deepEqual(applied, ['default session'])
})

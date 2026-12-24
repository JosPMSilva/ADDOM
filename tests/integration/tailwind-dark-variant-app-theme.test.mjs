import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const globals = fs.readFileSync(new URL('../../src/renderer/styles/globals.css', import.meta.url), 'utf8')

test('the dark: variant follows the app theme, not the operating system', () => {
  // Provider logos use dark:invert; keyed on the OS they vanish in Light on a dark Windows.
  assert.match(globals, /@custom-variant dark \(&:where\(\[data-app-theme="dark"\], \[data-app-theme="dark"\] \*\)\);/)
})

test('every stylesheet import comes before the first other rule, or CSS drops it', () => {
  const statements = globals.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('/*'))
  const firstOther = statements.findIndex((line) => !line.startsWith('@import'))
  const lastImport = statements.findLastIndex((line) => line.startsWith('@import'))
  assert.ok(firstOther === -1 || lastImport < firstOther, `@import after "${statements[firstOther]}"`)
})

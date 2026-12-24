import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (file) => fs.readFileSync(new URL(`../../src/renderer/${file}`, import.meta.url), 'utf8')

test('the terminal switch row is a field row, so its control lines up with the inputs at the right edge', () => {
  const fieldRow = read('components/ui/FieldRow.jsx')
  const permissionRow = read('components/settings/PermissionRow.jsx')
  assert.match(fieldRow, /justify-between/u)
  assert.match(fieldRow, /shrink-0 items-center justify-end/u)
  assert.match(permissionRow, /<FieldRow/u)
  assert.match(permissionRow, /<SettingsSwitch/u)
  assert.doesNotMatch(permissionRow, /justify-self-end/u)
})

test('the terminal settings subtitle names settings the page has, not a terminal type', () => {
  const settings = JSON.parse(read('i18n/locales/en/settings.json'))
  const description = settings.categories.terminal.description
  assert.match(description, /font/u)
  assert.doesNotMatch(description, /terminal type/iu)
})

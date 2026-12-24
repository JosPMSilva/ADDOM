import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const source = fs.readFileSync(path.resolve('src/renderer/components/CommandPalette.jsx'), 'utf8')

test('dismissing the command palette returns focus to where it was opened', () => {
  assert.match(source, /import \{ restoreDialogFocus, useDialogFocusTrap \} from '\.\/use-dialog-focus-trap\.mjs'/)
  assert.match(source, /openerRef\.current = document\.activeElement/)
  const dismiss = source.match(/const dismiss = useCallback\(\(\) => \{([\s\S]*?)\}, \[onClose\]\)/)
  assert.ok(dismiss, 'dismiss callback')
  assert.match(dismiss[1], /restoreDialogFocus\(openerRef\.current, \{ closingDialog: dialogRef\.current \}\)/)
  assert.match(source, /event\.key === 'Escape'\) \{\s*event\.preventDefault\(\)\s*dismiss\(\)/)
  // A backdrop click must not move focus to the page after it has been returned.
  assert.match(source, /event\.target !== event\.currentTarget\) return\s*\/\/[^\n]*\s*event\.preventDefault\(\)\s*dismiss\(\)/)
})

test('a command that ran keeps the focus it set', () => {
  const run = source.match(/const executeCommand = async \(item\) => \{([\s\S]*?)\n {2}\}\n/)
  assert.ok(run, 'executeCommand')
  assert.doesNotMatch(run[1], /restoreDialogFocus|dismiss\(/)
})

test('the palette keeps Tab inside and its search field is the combobox for the results', () => {
  assert.match(source, /useDialogFocusTrap\(open, dialogRef, \{ restoreFocus: false \}\)/)
  assert.ok(source.indexOf('useDialogFocusTrap(open') < source.indexOf('if (!open) return null'), 'the hook runs on every render')
  const input = source.match(/<input\s+ref=\{inputRef\}([\s\S]*?)\/>/)
  assert.ok(input, 'search input')
  assert.match(input[1], /role="combobox"/)
  assert.match(input[1], /aria-expanded="true"/)
  assert.match(input[1], /aria-autocomplete="list"/)
  assert.match(input[1], /aria-controls="command-palette-results"/)
  assert.match(input[1], /aria-activedescendant=/)
  // Results are reached with the arrow keys, not Tab, and a click leaves focus in the field.
  assert.match(source, /data-ui="command-palette-item"[\s\S]{0,200}tabIndex=\{-1\}\s+onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/)
})

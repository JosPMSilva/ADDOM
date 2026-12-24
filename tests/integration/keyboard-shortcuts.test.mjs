import test from 'node:test'
import assert from 'node:assert/strict'

import {
  KEYBOARD_SHORTCUTS,
  keyboardShortcutAria,
  keyboardShortcutLabel,
  matchesKeyboardShortcut,
} from '../../src/common/ui/keyboard-shortcuts.mjs'

// What each layout's keyboard sends (key, code, modifiers). Ctrl+Alt is how Windows sends AltGr.
const press = (key, code, mods = '') => ({
  key, code, ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s'), metaKey: mods.includes('m'),
})
const layoutMap = (entries) => new Map(Object.entries(entries))
const PT = layoutMap({ Slash: '-', Minus: '\'', Equal: '«', Backslash: '~', BracketLeft: '+', BracketRight: '´', Backquote: '\\', Period: '.', KeyC: 'c', KeyT: 't' })
const DE = layoutMap({ Slash: '-', Minus: 'ß', Equal: '´', Backslash: '#', BracketLeft: 'ü', BracketRight: '+', Backquote: '^', Period: '.', KeyY: 'z', KeyZ: 'y', KeyC: 'c' })
const FR = layoutMap({ Digit0: 'à', Digit6: '-', Equal: '=', Slash: '!', Period: ':', Backslash: '*', BracketRight: '$', Backquote: '²', KeyQ: 'a', KeyA: 'q', KeyC: 'c' })
const RU = layoutMap({ KeyC: 'с', KeyT: 'е', KeyP: 'з', KeyS: 'ы', KeyL: 'д', Period: 'ю', Backquote: 'ё', BracketLeft: 'х', BracketRight: 'ъ' })
const PL = layoutMap({ KeyC: 'c', KeyT: 't' })

// [layout name, map, press, the one shortcut it means ('' for none)]
const CASES = [
  ['US', null, press('P', 'KeyP', 'cs'), 'app.commandPalette'],
  ['US', null, press('/', 'Slash', 'c'), 'app.shortcuts'],
  ['US', null, press('=', 'Equal', 'c'), 'app.zoomIn'],
  ['US', null, press('+', 'Equal', 'cs'), 'app.zoomIn'],
  ['US', null, press('-', 'Minus', 'c'), 'app.zoomOut'],
  ['US', null, press('0', 'Digit0', 'c'), 'app.zoomReset'],
  ['US', null, press('{', 'BracketLeft', 'cs'), 'terminal.previousSession'],
  ['US', null, press('}', 'BracketRight', 'cs'), 'terminal.nextSession'],
  ['US', null, press('~', 'Backquote', 'cs'), 'terminal.newTerminal'],
  ['US', null, press('\\', 'Backslash', 'c'), 'editor.openToSide'],
  ['US', null, press('.', 'Period', 'c'), 'composer.nextMode'],
  ['US', null, press('c', 'KeyC', 'ca'), 'app.focusComposer'],
  ['US', null, press('b', 'KeyB', 'c'), 'app.toggleProjects'],
  ['US', null, press('b', 'KeyB', 'ca'), 'app.toggleSidePanel'],
  // Portuguese: / is Shift+7, - sits on the US / key, + on the US [ key, \ on the US ` key.
  ['PT', PT, press('/', 'Digit7', 'cs'), 'app.shortcuts'],
  ['PT', PT, press('-', 'Slash', 'c'), 'app.zoomOut'],
  ['PT', PT, press('+', 'BracketLeft', 'c'), 'app.zoomIn'],
  ['PT', PT, press('0', 'Digit0', 'c'), 'app.zoomReset'],
  ['PT', PT, press('*', 'BracketLeft', 'cs'), 'terminal.previousSession'],
  ['PT', PT, press('\\', 'Backquote', 'c'), ''],
  ['PT', PT, press('@', 'Digit2', 'ca'), ''],
  ['PT', PT, press('c', 'KeyC', 'ca'), 'app.focusComposer'],
  // German: QWERTZ, \ is AltGr+ß, / is Shift+7.
  ['DE', DE, press('z', 'KeyY', 'c'), ''],
  ['DE', DE, press('/', 'Digit7', 'cs'), 'app.shortcuts'],
  ['DE', DE, press('\\', 'Minus', 'ca'), ''],
  ['DE', DE, press('+', 'BracketRight', 'c'), 'app.zoomIn'],
  ['DE', DE, press('#', 'Backslash', 'c'), 'editor.openToSide'],
  // French AZERTY: digits need Shift; the 0 key types à.
  ['FR', FR, press('à', 'Digit0', 'c'), 'app.zoomReset'],
  ['FR', FR, press('@', 'Digit0', 'ca'), ''],
  ['FR', FR, press('-', 'Digit6', 'c'), 'app.zoomOut'],
  ['FR', FR, press('P', 'KeyP', 'cs'), 'app.commandPalette'],
  ['FR', FR, press(':', 'Period', 'c'), 'composer.nextMode'],
  // Russian: letters are Cyrillic; the physical key stands in.
  ['RU', RU, press('З', 'KeyP', 'cs'), 'app.commandPalette'],
  ['RU', RU, press('с', 'KeyC', 'ca'), 'app.focusComposer'],
  ['RU', RU, press('ы', 'KeyS', 'c'), 'editor.save'],
  ['RU', RU, press('х', 'BracketLeft', 'cs'), 'terminal.previousSession'],
  // Polish: AltGr+C types ć, which is text, not Ctrl+Alt+C.
  ['PL', PL, press('ć', 'KeyC', 'ca'), ''],
  ['PL', PL, press('c', 'KeyC', 'c'), ''],
]

const APP_MATCHED = KEYBOARD_SHORTCUTS.filter((shortcut) => shortcut.via === 'app')
// Areas whose shortcuts can be live at the same time: app-wide ones are live everywhere.
const overlaps = (a, b) => a === b || a === 'app' || b === 'app' || (a === 'composer' && b === 'chat') || (a === 'chat' && b === 'composer')

test('each press on each layout means one shortcut, and AltGr characters mean none', () => {
  for (const [layout, map, input, expected] of CASES) {
    const matched = APP_MATCHED.filter((shortcut) => matchesKeyboardShortcut(shortcut.id, input, { platform: 'win32', layoutMap: map }))
      .map((shortcut) => shortcut.id)
    const label = `${layout} ${JSON.stringify(input)}`
    if (!expected) {
      // Includes Ctrl+C alone, the terminal's own interrupt, which must stay unclaimed.
      assert.deepEqual(matched, [], label)
      continue
    }
    assert.ok(matched.includes(expected), `${label} should mean ${expected}, matched ${matched.join(', ')}`)
    const area = KEYBOARD_SHORTCUTS.find((shortcut) => shortcut.id === expected).area
    const clashes = matched.filter((id) => id !== expected && overlaps(area, KEYBOARD_SHORTCUTS.find((shortcut) => shortcut.id === id).area))
    assert.deepEqual(clashes, [], `${label} also matched ${clashes.join(', ')}`)
  }
})

test('no two shortcuts live at once share a chord on any layout', () => {
  for (const [layout, map, input] of CASES) {
    const matched = APP_MATCHED.filter((shortcut) => matchesKeyboardShortcut(shortcut.id, input, { platform: 'win32', layoutMap: map }))
    for (const a of matched) {
      for (const b of matched) {
        if (a !== b) assert.ok(!overlaps(a.area, b.area), `${layout} ${JSON.stringify(input)}: ${a.id} and ${b.id}`)
      }
    }
  }
})

test('macOS uses Cmd as the primary key and Cmd for the terminal clipboard', () => {
  assert.equal(matchesKeyboardShortcut('app.commandPalette', press('p', 'KeyP', 'ms'), { platform: 'darwin' }), true)
  assert.equal(matchesKeyboardShortcut('app.commandPalette', press('p', 'KeyP', 'cs'), { platform: 'darwin' }), false)
  assert.equal(matchesKeyboardShortcut('terminal.copySelection', press('c', 'KeyC', 'm'), { platform: 'darwin' }), true)
  assert.equal(matchesKeyboardShortcut('terminal.copySelection', press('c', 'KeyC', 'c'), { platform: 'win32' }), false)
  assert.equal(matchesKeyboardShortcut('terminal.pasteClipboard', press('v', 'KeyV', 'c'), { platform: 'win32' }), true)
  assert.equal(matchesKeyboardShortcut('terminal.pasteClipboard', press('v', 'KeyV', 'c'), { platform: 'linux' }), false)
})

test("labels name what the user's own keyboard prints", () => {
  assert.equal(keyboardShortcutLabel('app.commandPalette', { platform: 'win32' }), 'Ctrl+Shift+P')
  assert.equal(keyboardShortcutLabel('app.commandPalette', { platform: 'darwin' }), 'Cmd+Shift+P')
  assert.equal(keyboardShortcutLabel('app.focusComposer', { platform: 'darwin' }), 'Cmd+Option+C')
  assert.equal(keyboardShortcutLabel('editor.openToSide', { platform: 'win32' }), 'Ctrl+\\')
  assert.equal(keyboardShortcutLabel('editor.openToSide', { platform: 'win32', layoutMap: DE }), 'Ctrl+#')
  assert.equal(keyboardShortcutLabel('terminal.previousSession', { platform: 'win32', layoutMap: PT }), 'Ctrl+Shift++')
  assert.equal(keyboardShortcutLabel('composer.nextMode', { platform: 'win32', layoutMap: FR }), 'Ctrl+:')
  assert.equal(keyboardShortcutLabel('app.zoomIn', { platform: 'win32' }), 'Ctrl++')
  assert.equal(keyboardShortcutLabel('composer.stop'), 'Esc')
  assert.equal(keyboardShortcutAria('app.commandPalette', { platform: 'win32' }), 'Control+Shift+P')
  assert.equal(keyboardShortcutAria('chat.moveTab'), 'Alt+Shift+ArrowLeft Alt+Shift+ArrowRight')
})

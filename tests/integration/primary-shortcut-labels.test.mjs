import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { primaryModifierLabel, primaryShortcut } from '../../src/renderer/utils/primary-shortcut.mjs'

const localesRoot = path.resolve('src/renderer/i18n/locales')

test('shortcut labels name Ctrl on Windows and Linux and Cmd on macOS', () => {
  assert.equal(primaryModifierLabel('Win32'), 'Ctrl')
  assert.equal(primaryModifierLabel('Linux x86_64'), 'Ctrl')
  assert.equal(primaryModifierLabel('MacIntel'), 'Cmd')
  assert.equal(primaryShortcut('Shift+F', 'Windows'), 'Ctrl+Shift+F')
  assert.equal(primaryShortcut('P', 'macOS'), 'Cmd+P')
})

test('editor and zoom hints take the platform shortcut instead of a combined Ctrl/Cmd label', () => {
  for (const locale of fs.readdirSync(localesRoot)) {
    const core = JSON.parse(fs.readFileSync(path.join(localesRoot, locale, 'core.json'), 'utf8'))
    const settings = JSON.parse(fs.readFileSync(path.join(localesRoot, locale, 'settings.json'), 'utf8'))
    for (const value of [
      core.editorBrowser.quickOpen,
      core.editorBrowser.searchProject,
      core.editor.tabBar.togglePreviewTitle,
      core.editor.emptyState.shortcutHint,
    ]) {
      assert.match(value, /\{\{shortcut\}\}/, `${locale}: ${value}`)
      assert.doesNotMatch(value, /Cmd/, `${locale}: ${value}`)
    }
    const zoom = settings.blocks.uiScaling.applicationZoomDescription
    assert.match(zoom, /\{\{modifier\}\}/, `${locale}: ${zoom}`)
    assert.doesNotMatch(zoom, /Cmd/, `${locale}: ${zoom}`)
  }
})

test('remaining palette and empty-editor hints use the same platform helper', () => {
  for (const file of ['CommandPalette.jsx', 'editor/EditorFileTree.jsx']) {
    const source = fs.readFileSync(path.join('src/renderer/components', file), 'utf8')
    assert.match(source, /primaryShortcut\(/, file)
    assert.doesNotMatch(source, /Ctrl\+Shift\+P|Ctrl\+S to save/, file)
  }
})

test('Quick Open and project search dialogs pass the shortcut to their title as well as to the toolbar label', () => {
  const source = fs.readFileSync(path.join('src/renderer/components/editor/EditorProjectBrowser.jsx'), 'utf8')
  const title = source.slice(source.indexOf('const title ='), source.indexOf('const modal ='))
  assert.match(title, /shortcut: browserShortcut\(view\?\.kind\)/)
  assert.match(source, /label=\{t\(`core:editorBrowser\.\$\{key\}`, \{ shortcut: browserShortcut\(key\) \}\)\}/)
})

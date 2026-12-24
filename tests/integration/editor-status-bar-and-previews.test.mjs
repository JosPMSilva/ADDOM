import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { editorImagePreviewType } from '../../src/common/editor/file-languages.mjs'
import { FOLDER_ICON_BODIES } from '../../src/renderer/components/editor/folder-icon-data.mjs'
import {
  FOLDER_ICON_ALIAS_TABLE,
  folderIconBody,
  folderIconName,
} from '../../src/renderer/components/editor/folder-icons.mjs'
import {
  AUTO_LANGUAGE_ID,
  filterEditorLanguages,
  formatPreviewFileSize,
  previewFormatLabel,
} from '../../src/renderer/components/editor/editor-pane-helpers.mjs'
import useEditorStore from '../../src/renderer/store/useEditorStore.js'

describe('folder icons', () => {
  test('known folder names get their icon, case-insensitively; others the plain folder', () => {
    assert.equal(folderIconName('src'), 'src')
    assert.equal(folderIconName('Tests'), 'tests')
    assert.equal(folderIconName('__tests__'), 'tests')
    assert.equal(folderIconName('node_modules'), 'node')
    assert.equal(folderIconName('.github'), 'github')
    assert.equal(folderIconName('my-folder'), 'folder')
    assert.equal(folderIconName(''), 'folder')
  })

  test('every alias points to an icon with a closed and an open body', () => {
    const seen = new Map()
    for (const [icon, names] of Object.entries(FOLDER_ICON_ALIAS_TABLE)) {
      assert.ok(Array.isArray(FOLDER_ICON_BODIES[icon]), `${icon} has bodies`)
      assert.equal(FOLDER_ICON_BODIES[icon].length, 2, `${icon} has closed and open`)
      for (const name of names) {
        assert.equal(name, name.toLowerCase(), `${name} is lower case`)
        assert.ok(!seen.has(name), `${name} is listed under ${seen.get(name)} and ${icon}`)
        seen.set(name, icon)
      }
    }
  })

  test('open and closed bodies differ and use theme tokens, not fixed colours', () => {
    assert.notEqual(folderIconBody('src', false), folderIconBody('src', true))
    assert.equal(folderIconBody('unknown-name', true), FOLDER_ICON_BODIES.folder[1])
    for (const [icon, bodies] of Object.entries(FOLDER_ICON_BODIES)) {
      for (const body of bodies) {
        assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, `${icon} has no hex colour`)
        assert.match(body, /var\(--file-icon-/, `${icon} uses a file icon token`)
      }
    }
  })
})

describe('image preview types', () => {
  test('image files get a media type; others and dotfiles do not', () => {
    assert.equal(editorImagePreviewType('assets/photo.PNG'), 'image/png')
    assert.equal(editorImagePreviewType('a\\b\\pic.jpeg'), 'image/jpeg')
    assert.equal(editorImagePreviewType('logo.svg'), 'image/svg+xml')
    assert.equal(editorImagePreviewType('icon.webp'), 'image/webp')
    assert.equal(editorImagePreviewType('doc.pdf'), '')
    assert.equal(editorImagePreviewType('notes.md'), '')
    assert.equal(editorImagePreviewType('.png'), '')
    assert.equal(editorImagePreviewType(''), '')
  })

  test('file sizes read in B, KB and MB', () => {
    assert.equal(formatPreviewFileSize(512), '512 B')
    assert.equal(formatPreviewFileSize(2048), '2.0 KB')
    assert.equal(formatPreviewFileSize(5 * 1024 * 1024), '5.0 MB')
    assert.equal(formatPreviewFileSize(-3), '0 B')
    assert.equal(previewFormatLabel('image/png'), 'PNG')
    assert.equal(previewFormatLabel('image/jpeg'), 'JPEG')
    assert.equal(previewFormatLabel('image/svg+xml'), 'SVG')
    assert.equal(previewFormatLabel('image/x-icon'), 'ICO')
    assert.equal(previewFormatLabel('image/vnd.microsoft.icon'), 'ICO')
  })
})

describe('language picker filter', () => {
  const languages = [
    { id: 'javascript', name: 'JavaScript', extensions: ['.js', '.mjs'] },
    { id: 'typescript', name: 'TypeScript', extensions: ['.ts', '.tsx'] },
    { id: 'json', name: 'JSON', extensions: ['.json'] },
    { id: 'plaintext', name: 'Plain Text', extensions: ['.txt'] },
    { id: 'rust', name: 'Rust', extensions: ['.rs'] },
  ]

  test('an empty query keeps every language in order', () => {
    assert.deepEqual(filterEditorLanguages(languages, '  '), languages)
  })

  test('name prefixes come first, then extensions, then anywhere in the name', () => {
    assert.deepEqual(filterEditorLanguages(languages, 'j').map((l) => l.id), ['javascript', 'json'])
    assert.deepEqual(filterEditorLanguages(languages, 'script').map((l) => l.id), ['javascript', 'typescript'])
    assert.deepEqual(filterEditorLanguages(languages, 'rs').map((l) => l.id), ['rust'])
    assert.deepEqual(filterEditorLanguages(languages, '.tsx').map((l) => l.id), ['typescript'])
    assert.deepEqual(filterEditorLanguages(languages, 'text').map((l) => l.id), ['plaintext'])
    assert.deepEqual(filterEditorLanguages(languages, 'zzz'), [])
  })

  test('auto detect is the empty id', () => {
    assert.equal(AUTO_LANGUAGE_ID, '')
  })
})

describe('status bar store actions', () => {
  const project = path.join(os.tmpdir(), 'editor-status-project')
  const originalWindow = global.window
  let saves
  let saveResult

  beforeEach(() => {
    useEditorStore.getState().clearAllTabs()
    saves = []
    saveResult = { ok: true, diskRevision: 'saved' }
    global.window = { addom: { file: {
      readFile: async () => ({ ok: true, content: 'let x = 1\n', diskRevision: 'r1', encoding: 'utf8' }),
      saveFile: async (_project, filePath, content, encoding) => {
        saves.push({ filePath, content, encoding })
        return saveResult
      },
    } } }
  })
  afterEach(() => {
    useEditorStore.getState().clearAllTabs()
    global.window = originalWindow
  })

  const tabOf = (id) => useEditorStore.getState().tabs.find((tab) => tab.id === id)

  test('a chosen language sticks until auto detect restores the file-name language', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'src/build.txt')
    assert.equal(tabOf(tabId).language, 'plaintext')
    assert.equal(useEditorStore.getState().setTabLanguage(tabId, 'rust'), true)
    assert.equal(tabOf(tabId).language, 'rust')
    assert.equal(tabOf(tabId).languageOverride, true)
    assert.equal(useEditorStore.getState().setTabLanguage(tabId, 'rust'), false)
    assert.equal(useEditorStore.getState().setTabLanguage(tabId, ''), true)
    assert.equal(tabOf(tabId).language, 'plaintext')
    assert.equal(tabOf(tabId).languageOverride, false)
    assert.equal(useEditorStore.getState().setTabLanguage('missing-tab', 'rust'), false)
  })

  test('save with encoding sends a clean file to be written in the new encoding', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'notes.txt')
    // A plain save of an unmodified file writes nothing.
    assert.equal((await useEditorStore.getState().saveTab(project, tabId)).reason, 'clean_buffer')
    assert.equal(saves.length, 0)
    const result = await useEditorStore.getState().saveTabWithEncoding(project, tabId, 'utf16le')
    assert.equal(result.ok, true)
    assert.deepEqual(saves, [{ filePath: 'notes.txt', content: 'let x = 1\n', encoding: 'utf16le' }])
    assert.equal(tabOf(tabId).fileEncoding, 'utf16le')
    assert.deepEqual(await useEditorStore.getState().saveTabWithEncoding(project, tabId, 'utf16le'), { ok: true, unchanged: true })
    assert.equal(saves.length, 1)
  })

  test('a disk change redraws image and PDF previews', async () => {
    window.addom.file.readFile = async () => ({ ok: false, reason: 'file_not_text', error: 'binary' })
    const image = await useEditorStore.getState().openFile(project, 'picture.png')
    const pdf = await useEditorStore.getState().openFile(project, 'report.pdf')
    for (const [tabId, filePath] of [[image.tabId, 'picture.png'], [pdf.tabId, 'report.pdf']]) {
      assert.equal(tabOf(tabId).errorReason, 'file_not_text')
      const first = await useEditorStore.getState().handleExternalFileChange(project, filePath, { changedAt: 1000 })
      assert.deepEqual([first.handled, first.reloaded], [true, true])
      assert.equal(tabOf(tabId).previewRevision, 1)
      await useEditorStore.getState().handleExternalFileChange(project, filePath, { changedAt: 2000 })
      assert.equal(tabOf(tabId).previewRevision, 2)
    }
  })

  test('a deleted preview file is marked deleted, and redraws when it comes back', async () => {
    const present = { ok: false, reason: 'file_not_text', error: 'binary' }
    const gone = { ok: false, reason: 'file_not_found', error: 'File not found.' }
    window.addom.file.readFile = async () => present
    const { tabId } = await useEditorStore.getState().openFile(project, 'picture.png')

    window.addom.file.readFile = async () => gone
    const removed = await useEditorStore.getState().handleExternalFileChange(project, 'picture.png', { changedAt: 1000 })
    assert.deepEqual([removed.handled, removed.reloaded], [true, false])
    assert.equal(tabOf(tabId).deletedOnDisk, true)
    assert.equal(tabOf(tabId).previewRevision ?? 0, 0)
    assert.equal(tabOf(tabId).errorReason, 'file_not_text')

    window.addom.file.readFile = async () => present
    const restored = await useEditorStore.getState().handleExternalFileChange(project, 'picture.png', { changedAt: 2000 })
    assert.equal(restored.reloaded, true)
    assert.equal(tabOf(tabId).deletedOnDisk, false)
    assert.equal(tabOf(tabId).previewRevision, 1)
  })

  test('a file that never opened is not reported as deleted', async () => {
    window.addom.file.readFile = async () => ({ ok: false, reason: 'file_not_found', error: 'File not found.' })
    const { tabId } = await useEditorStore.getState().openFile(project, 'missing.txt')
    await useEditorStore.getState().handleExternalFileChange(project, 'missing.txt', { changedAt: 1000 })
    assert.equal(!!tabOf(tabId).deletedOnDisk, false)
  })

  test('both preview panes reload on the preview revision', () => {
    const view = fs.readFileSync(new URL('../../src/renderer/components/editor/EditorPanelView.jsx', import.meta.url), 'utf8')
    assert.equal(view.match(/reloadKey=\{String\(tab\.previewRevision \|\| 0\)\}/g)?.length, 2)
    assert.equal(view.includes('reloadKey={String(tab.externalChangedAt'), false)
  })

  test('a failed save keeps the old encoding, and unknown encodings fall back to UTF-8', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'notes.txt')
    saveResult = { ok: false, reason: 'write_failed' }
    assert.equal((await useEditorStore.getState().saveTabWithEncoding(project, tabId, 'utf8-bom')).ok, false)
    assert.equal(tabOf(tabId).fileEncoding, 'utf8')
    saveResult = { ok: true, diskRevision: 'saved' }
    // 'latin1' is not offered, so it reads as UTF-8: the file's own encoding, nothing to write.
    assert.deepEqual(await useEditorStore.getState().saveTabWithEncoding(project, tabId, 'latin1'), { ok: true, unchanged: true })
    assert.equal(saves.length, 1)
  })
})

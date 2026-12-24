import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerFileHandlers } from '../../src/main/ipc-handlers/file.mjs'
import {
  FILE_TREE_MENU_ICONS,
  FILE_TREE_MENU_LABEL_KEYS,
  buildFileTreeMenuItems,
  newEntryFolderPrefix,
  resolveFileTreeAbsolutePath,
} from '../../src/renderer/components/editor/editor-file-tree-menu.mjs'

const readSource = (file) => fs.readFileSync(new URL(`../../src/renderer/components/editor/${file}`, import.meta.url), 'utf8')

test('file tree menu offers file and folder variants with delete last', () => {
  assert.deepEqual(buildFileTreeMenuItems({ type: 'file', isText: true }),
    ['open', '-', 'reveal', 'copy_path', 'copy_relative_path', '-', 'rename', 'delete'])
  assert.deepEqual(buildFileTreeMenuItems({ type: 'file', isText: false }),
    ['open', 'open_external', '-', 'reveal', 'copy_path', 'copy_relative_path', '-', 'rename', 'delete'])
  assert.deepEqual(buildFileTreeMenuItems({ type: 'dir' }),
    ['create_file', 'create_directory', '-', 'reveal', 'copy_path', 'copy_relative_path', '-', 'rename', 'delete'])
  for (const action of new Set([...buildFileTreeMenuItems({ type: 'dir' }), ...buildFileTreeMenuItems({ type: 'file' })])) {
    if (action === '-') continue
    assert.ok(FILE_TREE_MENU_LABEL_KEYS[action], action)
    assert.ok(FILE_TREE_MENU_ICONS[action], action)
  }
  const en = JSON.parse(fs.readFileSync(new URL('../../src/renderer/i18n/locales/en/core.json', import.meta.url), 'utf8'))
  for (const key of Object.values(FILE_TREE_MENU_LABEL_KEYS)) {
    const [, dotted] = key.split(':')
    assert.equal(typeof dotted.split('.').reduce((node, part) => node?.[part], en), 'string', key)
  }
})

test('copy path keeps the project folder separator', () => {
  assert.equal(resolveFileTreeAbsolutePath('C:\\Users\\me\\site', 'assets/hero.png'), 'C:\\Users\\me\\site\\assets\\hero.png')
  assert.equal(resolveFileTreeAbsolutePath('C:/workspace/fixture/', 'notes.txt'), 'C:\\workspace\\fixture\\notes.txt')
  assert.equal(resolveFileTreeAbsolutePath('/home/me/site', 'src/a.js'), '/home/me/site/src/a.js')
  assert.equal(resolveFileTreeAbsolutePath('', 'src/a.js'), 'src/a.js')
})

test('a new file starts in the folder of the row used last', () => {
  assert.equal(newEntryFolderPrefix({ path: 'src/pages', type: 'dir' }), 'src/pages/')
  assert.equal(newEntryFolderPrefix({ path: 'src/pages/list.ts', type: 'file' }), 'src/pages/')
  assert.equal(newEntryFolderPrefix({ path: 'README.md', type: 'file' }), '')
  assert.equal(newEntryFolderPrefix(null), '')
})

test('right-click opens a pointer menu instead of the centered file actions dialog', () => {
  const browser = readSource('EditorProjectBrowser.jsx')
  assert.doesNotMatch(browser, /kind: 'fileActions'/)
  assert.doesNotMatch(browser, /view\.kind === 'fileActions'/)
  assert.match(browser, /<FileTree \{\.\.\.treeProps\} headerActions=\{headerActions\} onEntryActions=\{openEntryMenu\}/)
  assert.match(browser, /event\?\.type === 'contextmenu'/)
  const tree = readSource('EditorFileTree.jsx')
  assert.equal(tree.match(/onEntryActions\?\.\(node, event\)/g)?.length, 4)
  assert.match(readSource('EditorFileTreeContextMenu.jsx'), /<PointerMenu/)
  const menu = fs.readFileSync(path.resolve('src/renderer/components/ui/PointerMenu.jsx'), 'utf8')
  assert.match(menu, /role="menu"/)
  assert.match(menu, /createPortal\(/)
  assert.doesNotMatch(menu, /bg-overlay-scrim/)
})

test('reveal shows registered project entries in the file manager and refuses anything else', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-reveal-entry-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const project = path.join(base, 'project')
  fs.mkdirSync(path.join(project, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(project, 'assets', 'walkthrough.webm'), 'video')
  fs.writeFileSync(path.join(base, 'outside.txt'), 'x')
  const handlers = new Map(), revealed = []
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
    showItemInFolderImpl: (filePath) => { revealed.push(filePath) },
  })
  const reveal = (filePath, root = project) => handlers.get('v1:file:revealEntry')({}, { project: root, filePath })
  assert.deepEqual(await reveal('assets/walkthrough.webm'), { ok: true })
  assert.deepEqual(await reveal('assets'), { ok: true })
  assert.deepEqual(revealed, [path.join(project, 'assets', 'walkthrough.webm'), path.join(project, 'assets')])
  assert.equal((await reveal('missing.txt')).error, 'file_not_found')
  assert.equal((await reveal('')).error, 'path_required')
  assert.equal((await reveal('../outside.txt')).ok, false)
  assert.equal((await reveal('outside.txt', base)).error, 'project_not_registered')
  assert.equal(revealed.length, 2)
})

test('audio and video files open in the system application; launchable types stay refused', async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-media-open-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  const handlers = new Map(), opened = []
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
    openPathImpl: async (filePath) => { opened.push(filePath); return '' },
  })
  const open = (filePath) => handlers.get('v1:file:openExternal')({}, { project, filePath })
  for (const extension of ['.webm', '.mp4', '.mov', '.mp3', '.wav', '.WEBM']) {
    fs.writeFileSync(path.join(project, `clip${extension}`), 'media')
    assert.deepEqual(await open(`clip${extension}`), { ok: true }, extension)
  }
  for (const extension of ['.exe', '.html', '.ps1']) {
    fs.writeFileSync(path.join(project, `run${extension}`), 'x')
    assert.equal((await open(`run${extension}`)).error, 'document_type_required', extension)
  }
  assert.equal(opened.length, 6)
})

test('project search says "No results" only for a query, Quick Open also for an empty project, and keys each match by its column', () => {
  const browser = readSource('EditorProjectBrowser.jsx')
  // Quick Open lists files before any query, so it says so when a project has none.
  assert.match(browser, /!loading && !results\.length && \(view\?\.kind === 'quickOpen' \|\| query\.trim\(\)\) \?/)
  // Two matches on one line (app.js:4:1 and app.js:4:16) need distinct keys.
  assert.match(browser, /key=\{`\$\{result\.filePath\}:\$\{result\.line \|\| 0\}:\$\{result\.column \|\| 0\}/)
})

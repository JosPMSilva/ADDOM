import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  DEFERRED_DIRS,
  MAX_DIR_ENTRIES,
  listProjectTree,
} from '../../src/main/ipc-handlers/file-tree-listing.mjs'
import { flattenVisibleTree } from '../../src/renderer/components/editor/editor-file-tree-helpers.mjs'
import {
  collectExpandedDeferredPaths,
  findTreeNode,
  isDeferredTreeNode,
  isOmittedEntriesNode,
  patchTreeNode,
} from '../../src/renderer/components/editor/deferred-tree-nodes.mjs'

function createProject(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-tree-'))
  for (const [relPath, content] of Object.entries(files)) {
    const abs = path.join(root, relPath)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content)
  }
  return root
}

test('tracked build and editor-config folders stay reachable while .git stays hidden', async (t) => {
  const root = createProject({
    'src/index.js': '',
    'build/installer.nsh': '',
    '.vscode/settings.json': '{}',
    'node_modules/pkg/index.js': '',
    '.git/HEAD': 'ref: refs/heads/main',
  })
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const tree = await listProjectTree(root)
  const names = tree.map((node) => node.name)
  assert.ok(names.includes('build'), 'build/ is listed')
  assert.ok(names.includes('.vscode'), '.vscode/ is listed')
  assert.ok(names.includes('node_modules'), 'node_modules/ is listed')
  assert.ok(!names.includes('.git'), '.git/ is hidden')

  const build = findTreeNode(tree, 'build')
  assert.equal(build.deferred, true)
  assert.equal(build.deferredReason, 'generated')
  assert.deepEqual(build.children, [])

  // Editor configuration is ordinary source and is listed eagerly.
  const vscode = findTreeNode(tree, '.vscode')
  assert.notEqual(vscode.deferred, true)
  assert.equal(findTreeNode(tree, '.vscode/settings.json')?.type, 'file')
  assert.ok(DEFERRED_DIRS.has('dist'))
})

test('a deferred folder loads one level with project-relative paths', async (t) => {
  const root = createProject({
    'build/installer.nsh': '',
    'build/legal/NOTICES.txt': '',
  })
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const children = await listProjectTree(root, { relDir: 'build', levels: 1 })
  assert.deepEqual(children.map((node) => node.path), ['build/legal', 'build/installer.nsh'])
  assert.equal(findTreeNode(children, 'build/legal').deferred, true)
  assert.equal(findTreeNode(children, 'build/legal').deferredReason, 'limit')
})

test('the eager listing stops descending at the node budget but keeps each folder complete', async (t) => {
  const files = {}
  for (let dir = 0; dir < 5; dir += 1) {
    for (let file = 0; file < 5; file += 1) files[`d${dir}/f${file}.txt`] = ''
  }
  const root = createProject(files)
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const tree = await listProjectTree(root, { maxNodes: 12 })
  assert.equal(tree.length, 5, 'all top-level folders are listed')
  const loaded = tree.filter((node) => !node.deferred)
  const deferred = tree.filter((node) => node.deferred)
  assert.ok(loaded.length >= 1)
  assert.ok(deferred.length >= 1)
  for (const node of loaded) assert.equal(node.children.length, 5, `${node.name} lists every file`)
  for (const node of deferred) assert.equal(node.deferredReason, 'limit')
})

test('tree helpers patch one node immutably and find expanded folders that need loading', () => {
  const tree = [
    { name: 'src', path: 'src', type: 'dir', children: [{ name: 'a.js', path: 'src/a.js', type: 'file' }] },
    { name: 'build', path: 'build', type: 'dir', children: [], deferred: true },
  ]
  const patched = patchTreeNode(tree, 'build', { deferred: false, children: [{ name: 'x', path: 'build/x', type: 'file' }] })
  assert.notEqual(patched, tree)
  assert.equal(patched[0], tree[0], 'untouched branches keep identity')
  assert.equal(isDeferredTreeNode(patched[1]), false)
  assert.equal(patchTreeNode(tree, 'missing', { deferred: false }), tree)

  const nested = [{ name: 'a', path: 'a', type: 'dir', deferred: true, children: [] }]
  assert.deepEqual(collectExpandedDeferredPaths(nested, new Set(['a', 'src'])), ['a'])
})

test('a full refresh restores nested expanded folders level by level', async (t) => {
  const { createEditorDeferredTreeActions } = await import('../../src/renderer/store/editor-deferred-tree-store.js')
  const listings = {
    build: [{ name: 'legal', path: 'build/legal', type: 'dir', children: [], deferred: true }],
    'build/legal': [{ name: 'NOTICES.txt', path: 'build/legal/NOTICES.txt', type: 'file' }],
    'build/broken': null,
  }
  const requested = []
  const previousWindow = globalThis.window
  globalThis.window = {
    addom: {
      file: {
        listDirectory: async (_project, dirPath) => {
          requested.push(dirPath)
          if (!listings[dirPath]) throw new Error('unreadable')
          return listings[dirPath]
        },
      },
    },
  }
  t.after(() => { globalThis.window = previousWindow })

  let state = {
    treeProjectFolder: 'C:/workspace/addom',
    expandedDirs: new Set(['build', 'build/legal']),
    tree: [{ name: 'build', path: 'build', type: 'dir', children: [], deferred: true }],
  }
  const get = () => state
  const set = (update) => { state = { ...state, ...(typeof update === 'function' ? update(state) : update) } }
  state = { ...state, ...createEditorDeferredTreeActions({ set, get }) }

  await state.restoreExpandedDeferredDirs()

  assert.deepEqual(requested, ['build', 'build/legal'])
  assert.equal(findTreeNode(state.tree, 'build/legal/NOTICES.txt')?.type, 'file')
  assert.equal(isDeferredTreeNode(findTreeNode(state.tree, 'build/legal')), false)

  // A folder that fails to load is attempted once and reports its error instead of looping.
  state = {
    ...state,
    expandedDirs: new Set(['build/broken']),
    tree: [{ name: 'build', path: 'build', type: 'dir', deferred: false, children: [
      { name: 'broken', path: 'build/broken', type: 'dir', children: [], deferred: true },
    ] }],
  }
  requested.length = 0
  await state.restoreExpandedDeferredDirs()
  assert.deepEqual(requested, ['build/broken'])
  assert.equal(findTreeNode(state.tree, 'build/broken').loadError, 'unreadable')
})

test('a very wide folder lists a bounded number of entries and reports the rest', async (t) => {
  const files = { 'wide/sub/inner.txt': '' }
  for (let index = 0; index < 60; index += 1) files[`wide/f${String(index).padStart(3, '0')}.txt`] = ''
  const root = createProject(files)
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const tree = await listProjectTree(root, { maxDirEntries: 25 })
  const wide = findTreeNode(tree, 'wide')
  assert.equal(wide.children.length, 26, '25 entries plus one marker')
  assert.equal(wide.children[0].path, 'wide/sub', 'folders stay first so they remain reachable')
  const marker = wide.children.at(-1)
  assert.equal(isOmittedEntriesNode(marker), true)
  assert.equal(marker.omittedCount, 36)
  assert.equal(findTreeNode(tree, marker.path), null, 'the marker never resolves as a real path')

  // A one-level load of the same folder applies the same bound.
  const children = await listProjectTree(root, { relDir: 'wide', levels: 1, maxDirEntries: 25 })
  assert.equal(children.at(-1).omittedCount, 36)

  // The marker is not a tree item for keyboard navigation.
  const rows = flattenVisibleTree(tree, new Set(['wide']))
  assert.equal(rows.some((row) => isOmittedEntriesNode(row)), false)
  assert.ok(MAX_DIR_ENTRIES <= 5_000, 'the default per-folder bound stays small enough for IPC')
})

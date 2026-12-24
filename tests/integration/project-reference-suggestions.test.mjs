import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  clearProjectReferenceIndex,
  suggestFromIndex,
  suggestProjectReferences,
} from '../../src/main/ipc-handlers/project-reference-suggestions.mjs'

const safePath = (project, relative) => path.resolve(project, relative)

function makeProject(files, { git = true, ignore = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-at-'))
  for (const [filePath, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true })
    fs.writeFileSync(path.join(root, filePath), content)
  }
  if (ignore) fs.writeFileSync(path.join(root, '.gitignore'), ignore)
  if (git) execFileSync('git', ['init', '-q'], { cwd: root })
  return root
}

const paths = (result) => result.entries.map((entry) => entry.path)

test.afterEach(() => clearProjectReferenceIndex())

test('ignored files stay out of the @ picker in a git project', async () => {
  const root = makeProject({
    'src/events.ts': '', '.vite-cache/deps/events-chunk.js': '', 'dist/events.js': '',
  }, { ignore: '.vite-cache/\ndist/\n' })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, 'events', safePath)), ['src/events.ts'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a project outside git still lists its files', async () => {
  const root = makeProject({ 'notes/plan.md': '' }, { git: false })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, 'plan', safePath)), ['notes/plan.md'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('bare @ lists the top level, folders first; a folder with a slash lists its contents', async () => {
  const root = makeProject({
    'README.md': '', 'src/a.js': '', 'src/lib/b.js': '', 'docs/guide.md': '',
  })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, '', safePath)), ['docs/', 'src/', 'README.md'])
    assert.deepEqual(paths(await suggestProjectReferences(root, 'src/', safePath)), ['src/lib/', 'src/a.js'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a file whose name matches ranks above deeper or scattered path matches', async () => {
  const root = makeProject({
    'src/renderer/components/ChatPanel.jsx': '',
    'src/renderer/components/chat/ChatPanelView.jsx': '',
    'tests/chat-panel-runbook.test.mjs': '',
    'src/chat/apanel.js': '',
  })
  try {
    const ranked = paths(await suggestProjectReferences(root, 'chatpanel', safePath))
    assert.deepEqual(ranked.slice(0, 2), ['src/renderer/components/ChatPanel.jsx', 'src/renderer/components/chat/ChatPanelView.jsx'])
    assert.equal(ranked.includes('tests/chat-panel-runbook.test.mjs'), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('plans ADDOM saved stay pickable although its own .gitignore hides them from git', async () => {
  const root = makeProject({ '.addom/plans/.gitignore': '*\n', '.addom/plans/2026-12-02-plan.md': '', 'src/a.js': '' })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, 'plan', safePath)), ['.addom/plans/', '.addom/plans/2026-12-02-plan.md'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('letters in order must sit side by side or start a word, so scattered matches drop out', async () => {
  const root = makeProject({
    'packages/core/src/loop/cancel.ts': '', 'docs/plan.md': '',
    'tests/thread-memory-compaction.test.mjs': '', 'README.md': '',
    'src/chat/ChatPanelComposerArea.jsx': '', 'src/main/council-mode.mjs': '',
  })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, 'plan', safePath)), ['docs/plan.md'])
    assert.deepEqual(paths(await suggestProjectReferences(root, 'readme', safePath)), ['README.md'])
    assert.equal(paths(await suggestProjectReferences(root, 'cpc', safePath)).includes('src/chat/ChatPanelComposerArea.jsx'), true)
    assert.deepEqual(paths(await suggestProjectReferences(root, 'council.mjs', safePath)), ['src/main/council-mode.mjs'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a tracked file deleted from disk is not suggested', async () => {
  const root = makeProject({ 'src/kept.js': '', 'src/gone.js': '' })
  try {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    git('add', '.')
    git('commit', '-qm', 'init')
    fs.rmSync(path.join(root, 'src/gone.js'))
    assert.deepEqual(paths(await suggestProjectReferences(root, 'src/', safePath)), ['src/kept.js'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('files only mode leaves folders out and lists the shallowest files for an empty query', async () => {
  const root = makeProject({ 'README.md': '', 'src/a.js': '', 'src/lib/b.js': '' })
  try {
    assert.deepEqual(paths(await suggestProjectReferences(root, '', safePath, { filesOnly: true })), ['README.md', 'src/a.js', 'src/lib/b.js'])
    assert.deepEqual(paths(await suggestProjectReferences(root, 'src', safePath, { filesOnly: true })), ['src/a.js', 'src/lib/b.js'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a source file comes before its test when both match alike', () => {
  const files = ['tests/tonight-page.test.ts', 'src/pages/tonight-page.ts', 'src/pages/tonight-page.spec.ts'].map((path) => ({ path, kind: 'file' }))
  assert.deepEqual(suggestFromIndex({ entries: files, directories: new Set() }, 'tonight-p').map((entry) => entry.path),
    ['src/pages/tonight-page.ts', 'tests/tonight-page.test.ts', 'src/pages/tonight-page.spec.ts'])
})

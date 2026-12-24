import test from 'node:test'
import assert from 'node:assert/strict'

import {
  clearProjectFilePresence,
  findProjectFileMatches,
  projectHasFile,
  UNSEARCHED_FOLDERS,
} from '../../src/renderer/components/chat/project-file-presence.mjs'
import { DEFERRED_DIRS } from '../../src/main/ipc-handlers/file-tree-listing.mjs'

test('a site name the project has no file for is not a file link', async () => {
  clearProjectFilePresence()
  const calls = []
  const findProjectFiles = async (project, query) => {
    calls.push(query)
    return { ok: true, files: query === 'package.json' ? ['package.json', 'docs/package.json.md'] : ['docs/amazon.es.md'], truncated: false }
  }
  assert.equal(await projectHasFile('C:/work/demo', 'Amazon.es', { findProjectFiles }), false)
  assert.equal(await projectHasFile('C:/work/demo', 'package.json', { findProjectFiles }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'amazon.ES', { findProjectFiles }), false)
  assert.deepEqual(calls, ['amazon.es', 'package.json'], 'a repeated name is answered from the cache')
})

test('a path matches only that file, and a bare name matches the name in any folder', async () => {
  clearProjectFilePresence()
  const findProjectFiles = async () => ({ ok: true, files: ['notes\\agent-notes.md', 'src/cli.js'], truncated: false })
  assert.equal(await projectHasFile('C:/work/demo', 'notes/agent-write-test.md', { findProjectFiles }), false)
  assert.equal(await projectHasFile('C:/work/demo', './notes/agent-notes.md', { findProjectFiles }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'cli.js', { findProjectFiles }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'lib/cli.js', { findProjectFiles }), false)
})

test('a bare name leads to the file where it is; the root file wins, several are all offered', async () => {
  const originalWindow = globalThis.window
  const files = ['packages\\web\\Index.html', 'README.md', 'docs/README.md', 'a/cli.ts', 'b/cli.ts']
  const findProjectFiles = async () => ({ ok: true, files, truncated: false })
  const wanted = { 'index.html': ['packages/web/Index.html'], 'readme.md': ['README.md'], 'cli.ts': ['a/cli.ts', 'b/cli.ts'], 'docs/README.md': ['docs/README.md'] }
  try {
    globalThis.window = { addom: { file: { findProjectFiles } } }
    for (const options of [{}, { findProjectFiles }]) {
      clearProjectFilePresence()
      for (const [name, paths] of Object.entries(wanted)) {
        assert.deepEqual(await findProjectFileMatches('C:/work/demo', name, options), { present: true, paths }, name)
      }
      assert.deepEqual(await findProjectFileMatches('C:/work/demo', 'gone.ts', options), { present: false, paths: [] })
    }
  } finally {
    globalThis.window = originalWindow
    clearProjectFilePresence()
  }
})

test('when the project listing cannot tell, the reference stays a link', async () => {
  clearProjectFilePresence()
  assert.equal(await projectHasFile('C:/work/demo', 'notes.md', { findProjectFiles: async () => ({ ok: true, files: [], truncated: true }) }), true)
  clearProjectFilePresence()
  assert.equal(await projectHasFile('C:/work/demo', 'notes.md', { findProjectFiles: async () => { throw new Error('ipc') } }), true)
  clearProjectFilePresence()
  assert.equal(await projectHasFile('C:/work/demo', 'notes.md', { findProjectFiles: async () => ({ ok: false }) }), true)
  assert.equal(await projectHasFile('', 'notes.md', { findProjectFiles: async () => ({ ok: true, files: [] }) }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'notes.md', { findProjectFiles: null }), true)
})

test('a file found missing is checked again after a short while, since an agent may create it', async () => {
  clearProjectFilePresence()
  let clock = 1_000
  let files = []
  const findProjectFiles = async () => ({ ok: true, files, truncated: false })
  const now = () => clock
  assert.equal(await projectHasFile('C:/work/demo', 'notes/report.md', { findProjectFiles, now }), false)
  files = ['notes/report.md']
  clock += 5_000
  assert.equal(await projectHasFile('C:/work/demo', 'notes/report.md', { findProjectFiles, now }), false)
  clock += 6_000
  assert.equal(await projectHasFile('C:/work/demo', 'notes/report.md', { findProjectFiles, now }), true)
})

test('a file inside a folder the finder does not walk keeps its link', async () => {
  clearProjectFilePresence()
  const findProjectFiles = async () => ({ ok: true, files: [], truncated: false })
  assert.equal(await projectHasFile('C:/work/demo', 'dist/index.html', { findProjectFiles }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'packages/app/node_modules/x/index.js', { findProjectFiles }), true)
  assert.equal(await projectHasFile('C:/work/demo', 'docs/dist.md', { findProjectFiles }), false)
})

test('the unsearched folders match the folders the project file finder skips', async () => {
  const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('../../src/main/ipc-handlers/file-project-browser.mjs', import.meta.url), 'utf8'))
  const listed = source.match(/const EXCLUDED = new Set\(\[\.\.\.DEFERRED_DIRS, ([^\]]*)\]\)/)
  assert.ok(listed, 'the finder still builds EXCLUDED from DEFERRED_DIRS plus a literal list')
  const extra = [...listed[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
  assert.deepEqual(new Set(UNSEARCHED_FOLDERS), new Set([...DEFERRED_DIRS, ...extra]))
})

test('default IPC finder coalesces concurrent file-presence lookups into one project listing', async () => {
  clearProjectFilePresence()
  const originalWindow = globalThis.window
  const calls = []
  try {
    globalThis.window = {
      addom: {
        file: {
          findProjectFiles: async (project, query) => {
            calls.push({ project, query })
            await new Promise((resolve) => setTimeout(resolve, 10))
            return {
              ok: true,
              files: ['package.json', 'src/index.ts', 'docs/plan.md'],
              truncated: false,
            }
          },
        },
      },
    }
    const targets = ['package.json', 'src/index.ts', 'index.ts', 'missing.ts', 'docs/plan.md', 'other/missing.md']
    const results = await Promise.all(targets.map((target) => projectHasFile('/work/demo', target)))
    assert.deepEqual(results, [true, true, true, false, true, false])
    assert.deepEqual(calls, [{ project: '/work/demo', query: '' }])
  } finally {
    globalThis.window = originalWindow
    clearProjectFilePresence()
  }
})

test('default IPC finder falls back to targeted query only when project index is truncated and missing', async () => {
  clearProjectFilePresence()
  const originalWindow = globalThis.window
  const calls = []
  try {
    globalThis.window = {
      addom: {
        file: {
          findProjectFiles: async (_project, query) => {
            calls.push(query)
            if (!query) {
              return { ok: true, files: ['package.json'], truncated: true }
            }
            if (query === 'deep/found.ts') {
              return { ok: true, files: ['deep/found.ts'], truncated: false }
            }
            return { ok: true, files: [], truncated: false }
          },
        },
      },
    }
    assert.equal(await projectHasFile('/work/big', 'package.json'), true)
    assert.deepEqual(calls, [''], 'hits from the first index batch skip targeted queries')
    assert.equal(await projectHasFile('/work/big', 'deep/found.ts'), true)
    assert.equal(await projectHasFile('/work/big', 'deep/missing.ts'), false)
    assert.deepEqual(calls, ['', 'deep/found.ts', 'deep/missing.ts'])
  } finally {
    globalThis.window = originalWindow
    clearProjectFilePresence()
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  THREAD_TITLE_MAX_CHARS,
  normalizeThreadTitle,
  sanitizeThreadTitleText,
} from '../../src/common/chat/thread-title.mjs'
import { mapThreadRow } from '../../src/main/workspace/workspace-store-utils.mjs'
import { closeDb } from '../../src/main/memory/db.mjs'
import { createThread, registerProject, renameThread } from '../../src/main/workspace/workspace-store.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

function isNativeDbLoadError(error) {
  const message = String(error?.message || '')
  return String(error?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION|better[-_ ]sqlite3/i.test(message)
}

test.after(() => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  return closeViteSsrLoader()
})

test('thread titles drop control and bidi override characters', () => {
  const unsafe = 'Fix\u0001 \u202Egpj.exe\u202C and \u2066isolate\u2069\u0085\ttab'
  assert.equal(sanitizeThreadTitleText(unsafe), 'Fix gpj.exe and isolate tab')
  assert.equal(normalizeThreadTitle('\u0001\u202E  '), '')
})

test('long titles are clipped to the stored limit with an ellipsis, not an internal marker', () => {
  const title = normalizeThreadTitle('a'.repeat(602))
  assert.equal(title.length, THREAD_TITLE_MAX_CHARS)
  assert.ok(title.endsWith('\u2026'))
  assert.doesNotMatch(title, /\[truncated\]/)
})

test('a mapped thread row has a sanitized title and an ellipsis-clipped preview', () => {
  const mapped = mapThreadRow({
    id: 'thread_1',
    project_id: 'project_1',
    title: 'Old\u202E title',
    latest_user_preview: 'd'.repeat(500),
  })
  assert.equal(mapped.title, 'Old title')
  assert.doesNotMatch(mapped.previewText, /\[truncated\]/)
  assert.ok(mapped.previewText.endsWith('\u2026'))
})

test('rename stores a sanitized title and rejects titles over the stated limit', (t) => {
  try {
    const project = registerProject(`C:/Users/example/Desktop/test/title-sanitize-${Date.now()}`).project
    const thread = createThread(project.id).thread
    const renamed = renameThread(project.id, thread.id, 'My\u0001 \u202Ename')
    assert.equal(renamed.thread.title, 'My name')
    assert.throws(
      () => renameThread(project.id, thread.id, 'x'.repeat(THREAD_TITLE_MAX_CHARS + 1)),
      new RegExp(`Thread title must be ${THREAD_TITLE_MAX_CHARS} characters or fewer`),
    )
    assert.throws(() => renameThread(project.id, thread.id, '\u202E\u0001'), /Thread title is required/)
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw error
  }
})

test('sidebar thread title isolates bidi text', async () => {
  const { default: ThreadRow } = await ssrLoadRendererModule('/components/workspace/WorkspaceThreadRow.jsx')
  const html = renderToStaticMarkup(
    React.createElement(ThreadRow, { thread: { id: 'thread', title: 'Inspect source' } }),
  )
  assert.match(html, /class="[^"]*\[unicode-bidi:isolate\][^"]*" data-ui="project-entry-thread-title">Inspect source</)
})
